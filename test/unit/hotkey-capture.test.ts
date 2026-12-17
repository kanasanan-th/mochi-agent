import test from 'node:test';
import assert from 'node:assert/strict';
import { acceleratorFromEvent, showAccelerator, type KeyPress } from '../../src/renderer/logic/hotkey-capture';

const press = (o: Partial<KeyPress> & { code: string; key: string }): KeyPress => ({
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...o
});

test('[happy] modifiers and a letter, the physical key whatever the layout', () => {
  assert.equal(
    acceleratorFromEvent(press({ key: 'm', code: 'KeyM', ctrlKey: true, altKey: true })),
    'CommandOrControl+Alt+M'
  );
  assert.equal(
    acceleratorFromEvent(press({ key: 'ท', code: 'KeyM', ctrlKey: true, altKey: true })),
    'CommandOrControl+Alt+M',
    'a Thai keyboard gives the same shortcut'
  );
  assert.equal(
    acceleratorFromEvent(press({ key: '@', code: 'Digit2', ctrlKey: true, shiftKey: true })),
    'CommandOrControl+Shift+2'
  );
});

test('[happy] function and named keys', () => {
  assert.equal(acceleratorFromEvent(press({ key: 'F12', code: 'F12', altKey: true })), 'Alt+F12');
  assert.equal(
    acceleratorFromEvent(press({ key: ' ', code: 'Space', ctrlKey: true, altKey: true })),
    'CommandOrControl+Alt+Space'
  );
  assert.equal(acceleratorFromEvent(press({ key: 'ArrowUp', code: 'ArrowUp', metaKey: true })), 'Super+Up');
});

test('[error] a lone modifier, a key without Ctrl/Alt/Win and unsupported keys give nothing', () => {
  assert.equal(acceleratorFromEvent(press({ key: 'Control', code: 'ControlLeft', ctrlKey: true })), null);
  assert.equal(acceleratorFromEvent(press({ key: 'm', code: 'KeyM' })), null);
  assert.equal(acceleratorFromEvent(press({ key: 'M', code: 'KeyM', shiftKey: true })), null);
  assert.equal(acceleratorFromEvent(press({ key: 'Escape', code: 'Escape', ctrlKey: true })), null);
  assert.equal(acceleratorFromEvent(press({ key: 'F25', code: 'F25', altKey: true })), null);
  assert.equal(acceleratorFromEvent(press({ key: 'Dead', code: 'Quote', ctrlKey: true })), null);
});

test('[happy] the screen text is readable', () => {
  assert.equal(showAccelerator('CommandOrControl+Alt+M'), 'Ctrl + Alt + M');
  assert.equal(showAccelerator('Super+Up'), 'Win + Up');
});
