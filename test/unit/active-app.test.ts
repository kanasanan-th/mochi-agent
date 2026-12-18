import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyWindowTitle, detectActiveMeeting } from '../../src/main/services/active-app.service';
import { createCompanion } from '../../src/renderer/logic/companion-runtime';
import { DEFAULT_PREFS, normalizePrefs } from '../../src/renderer/logic/companion';

test('[happy] classifyWindowTitle detects common meeting apps and ignores normal work windows', () => {
  assert.equal(classifyWindowTitle('Zoom Meeting'), true);
  assert.equal(classifyWindowTitle('Meet - abc-defg-hij - Google Chrome'), true);
  assert.equal(classifyWindowTitle('Weekly Standup | Microsoft Teams Meeting'), true);
  assert.equal(classifyWindowTitle('Cisco Webex Meetings'), true);
  assert.equal(classifyWindowTitle('Slack - Huddle in #engineering'), true);
  assert.equal(classifyWindowTitle('Discord - Voice Channel'), true);

  assert.equal(classifyWindowTitle('Visual Studio Code - ai-pet'), false);
  assert.equal(classifyWindowTitle('GitHub - Pull Requests'), false);
});

test('[happy] companion stays quiet when meetingWatch is enabled and a meeting is active', async () => {
  assert.equal(DEFAULT_PREFS.meetingWatch, false);
  assert.equal(normalizePrefs({ meetingWatch: true }).meetingWatch, true);

  let shown = 0;
  const comp = createCompanion({
    prefs: { ...DEFAULT_PREFS, enabled: true, level: 'chatty', meetingWatch: true },
    getState: () => ({ busy: false, cursorStillSec: 0 }),
    snapshot: async () => ({ git: { isRepo: true, behind: 5 }, clipboardText: '', inMeeting: true }),
    show: () => {
      shown += 1;
    }
  });
  const insight = await comp.tick({ force: true });
  assert.equal(insight, null);
  assert.equal(shown, 0);
});

test('[edge] detectActiveMeeting reports unsupported on non-Windows platforms without calling the reader', async () => {
  let called = false;
  const res = await detectActiveMeeting(async () => {
    called = true;
    return 'Zoom Meeting';
  }, 'linux');
  assert.equal(called, false);
  assert.deepEqual(res, { supported: false, inMeeting: false });
});

test('[error] handles malformed titles and reader failures safely without throwing', async () => {
  assert.equal(classifyWindowTitle(null), false);
  assert.equal(classifyWindowTitle(12345), false);
  assert.equal(classifyWindowTitle('x'.repeat(2000)), false);

  const failed = await detectActiveMeeting(async () => {
    throw new Error('Win32 unavailable');
  }, 'win32');
  assert.deepEqual(failed, { supported: true, inMeeting: false });
});

test('[notfound] empty or whitespace-only window titles return inMeeting: false', async () => {
  assert.equal(classifyWindowTitle(''), false);
  assert.equal(classifyWindowTitle('   '), false);

  const empty = await detectActiveMeeting(async () => '', 'win32');
  assert.deepEqual(empty, { supported: true, inMeeting: false });
});

test('[perf] classifying 50,000 window titles stays fast', () => {
  const samples = [
    'Visual Studio Code',
    'Zoom Meeting',
    'Meet - xyz-abcd-efg',
    'Windows Terminal',
    'Microsoft Teams Call'
  ];
  const t0 = performance.now();
  for (let i = 0; i < 50_000; i += 1) {
    classifyWindowTitle(samples[i % samples.length]);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 250, `50,000 title classifications took ${elapsed.toFixed(1)}ms`);
});
