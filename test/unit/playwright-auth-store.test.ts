import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PlaywrightAuthStore, type CryptoAdapter } from '../../src/main/services/playwright/auth-store.service';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-pw-auth-test-'));
}

function makeMockCrypto(available = true): CryptoAdapter {
  return {
    isAvailable: () => available,
    encrypt: (plain: string) => Buffer.from(`ENC:${Buffer.from(plain, 'utf8').toString('base64')}`, 'utf8'),
    decrypt: (cipher: Buffer) => {
      const s = cipher.toString('utf8');
      if (!s.startsWith('ENC:')) throw new Error('corrupt');
      return Buffer.from(s.slice(4), 'base64').toString('utf8');
    }
  };
}

test('[happy] PlaywrightAuthStore saves profiles, encrypts storageState, and cleans up temp file', () => {
  const dir = makeTempDir();
  try {
    const store = new PlaywrightAuthStore({ baseDir: dir, crypto: makeMockCrypto(true) });
    const proj = path.join(dir, 'sample-project');

    const saved = store.saveProfile(proj, {
      name: 'Staging Admin',
      targetType: 'web',
      targetUrl: 'https://staging.example.com',
      authMode: 'session'
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;

    const list = store.listProfiles(proj);
    assert.equal(list.length, 1);
    assert.equal(list[0].hasSession, false);

    const stateJson = JSON.stringify({ cookies: [{ name: 'sid', value: 'demo' }], origins: [] });
    const sess = store.saveSessionState(proj, saved.profile.id, stateJson);
    assert.equal(sess.ok, true);

    const refreshed = store.getProfile(proj, saved.profile.id);
    assert.equal(refreshed?.hasSession, true);

    const mat = store.materializeTempStorageState(proj, saved.profile.id);
    assert.equal(mat.ok, true);
    if (mat.ok) {
      assert.equal(fs.existsSync(mat.handle.filePath), true);
      assert.equal(fs.readFileSync(mat.handle.filePath, 'utf8'), stateJson);
      mat.handle.cleanup();
      assert.equal(fs.existsSync(mat.handle.filePath), false);
    }

    const cleared = store.clearSession(proj, saved.profile.id);
    assert.equal(cleared.ok, true);
    assert.equal(store.getProfile(proj, saved.profile.id)?.hasSession, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[notfound] PlaywrightAuthStore returns not found for unknown profile or missing session', () => {
  const dir = makeTempDir();
  try {
    const store = new PlaywrightAuthStore({ baseDir: dir, crypto: makeMockCrypto(true) });
    const proj = path.join(dir, 'proj');
    assert.equal(store.getProfile(proj, 'missing-id'), null);
    assert.equal(store.deleteProfile(proj, 'missing-id').ok, false);
    assert.equal(store.saveSessionState(proj, 'missing-id', '{}').ok, false);
    assert.equal(store.materializeTempStorageState(proj, 'missing-id').ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[error] PlaywrightAuthStore refuses plaintext session when encryption is unavailable and rejects bad JSON', () => {
  const dir = makeTempDir();
  try {
    const store = new PlaywrightAuthStore({ baseDir: dir, crypto: makeMockCrypto(false) });
    const proj = path.join(dir, 'proj');
    const saved = store.saveProfile(proj, {
      name: 'Local',
      targetType: 'web',
      targetUrl: 'http://localhost:3000'
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;

    const badJson = store.saveSessionState(proj, saved.profile.id, 'not-json');
    assert.equal(badJson.ok, false);

    const noEnc = store.saveSessionState(proj, saved.profile.id, '{"cookies":[]}');
    assert.equal(noEnc.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[edge] PlaywrightAuthStore isolates profiles by project path and updates existing profile by id', () => {
  const dir = makeTempDir();
  try {
    const store = new PlaywrightAuthStore({ baseDir: dir, crypto: makeMockCrypto(true) });
    const p1 = path.join(dir, 'proj-a');
    const p2 = path.join(dir, 'proj-b');

    const a = store.saveProfile(p1, { name: 'App A', targetType: 'web', targetUrl: 'http://localhost:3000' });
    assert.equal(a.ok, true);
    if (!a.ok) return;

    assert.equal(store.listProfiles(p2).length, 0);

    const updated = store.saveProfile(p1, {
      id: a.profile.id,
      name: 'App A Renamed',
      targetType: 'web',
      targetUrl: 'http://localhost:4000'
    });
    assert.equal(updated.ok, true);
    assert.equal(store.listProfiles(p1).length, 1);
    assert.equal(store.listProfiles(p1)[0].name, 'App A Renamed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
