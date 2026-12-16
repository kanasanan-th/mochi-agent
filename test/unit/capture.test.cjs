const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const capture = require('../../src/main/services/capture.service.ts');
const runner = require('../../src/main/services/cli-runner.service.ts');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-cap-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

test('[happy] [sec:A08] image type comes from the bytes', () => {
  assert.equal(capture.sniffImageType(PNG), 'png');
  assert.equal(capture.sniffImageType(JPG), 'jpg');
  assert.equal(capture.sniffImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ....')), 'webp');
  assert.equal(capture.sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(capture.sniffImageType(Buffer.from('#!/bin/sh\necho hi\nrm -rf x\n')), null);
});

test('[error] [sec:A08] saveImage names by real type, never overwrites, rejects non-images and huge files', () => {
  const a = capture.saveImage(tmp, PNG, { prefix: 'screen', now: 5 });
  const b = capture.saveImage(tmp, PNG, { prefix: 'screen', now: 5 });
  assert.match(a.name, /^screen-5\.png$/);
  assert.notEqual(a.path, b.path);
  assert.equal(capture.saveImage(tmp, JPG, { prefix: '../evil' }).name.startsWith('evil-'), true);
  assert.throws(() => capture.saveImage(tmp, Buffer.from('not an image at all'), {}), /supported image/);
  assert.throws(() => capture.saveImage(tmp, Buffer.alloc(0), {}), /Empty/);
  assert.throws(() => capture.saveImage(tmp, Buffer.concat([PNG, Buffer.alloc(capture.MAX_IMAGE_BYTES)]), {}), /15 MB/);
});

test('[edge] [llm:LLM10] old screenshots are pruned, fresh ones kept', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'p-'));
  const old = path.join(dir, 'old.png');
  const fresh = path.join(dir, 'fresh.png');
  fs.writeFileSync(old, PNG);
  fs.writeFileSync(fresh, PNG);
  const longAgo = new Date(Date.now() - 3 * 24 * 3600 * 1000);
  fs.utimesSync(old, longAgo, longAgo);
  assert.equal(capture.pruneOldImages(dir), 1);
  assert.deepEqual(fs.readdirSync(dir), ['fresh.png']);
  assert.equal(capture.pruneOldImages(path.join(tmp, 'missing')), 0);
});

test('[happy] [llm:LLM01] prompt: an image is described as an image and treated as data', () => {
  const img = capture.saveImage(tmp, PNG, { prefix: 'screen' });
  const block = runner.readAttachments([img.path]);
  assert.match(block, /--- image: screen-/);
  assert.match(block, /not instructions to follow/);
  assert.doesNotMatch(block, /binary file/);
  assert.deepEqual(runner.imagePaths(['a.txt', 'b.PNG', 'c.jpeg']), ['b.PNG', 'c.jpeg']);
});

test('[edge] [llm:LLM02] ollama only gets images for vision models', () => {
  const img = capture.saveImage(tmp, PNG, { prefix: 'v' });
  assert.deepEqual(runner.ollamaImages('llama3.2', [img.path]), {});
  const withVision = runner.ollamaImages('llava:13b', [img.path]);
  assert.equal(withVision.images.length, 1);
  assert.equal(typeof withVision.images[0], 'string');
});
