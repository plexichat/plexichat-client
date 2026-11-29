// Regression: the PlexiScript Quick Open palette is mounted at the end of
// <body> and focuses its combobox on open. Escape (and the explicit close
// button) removed that focused node, dropping keyboard focus to <body> with
// no restoration to the invoking control. Scalar/attribute assertions only;
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;

const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');

function makePalette() {
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: { files: [{ id: 'a', name: 'alpha.js' }], recentFiles: [] },
    $: (id) => document.getElementById(id),
    switchActiveFile: () => {},
  };
  return createQuickOpenPalette(ctx);
}

function withTrigger() {
  const trigger = document.createElement('button');
  trigger.className = 'quick-open-trigger';
  document.body.appendChild(trigger);
  trigger.focus();
  return trigger;
}

test('Escape dismisses Quick Open and restores focus to the invoking control', () => {
  const trigger = withTrigger();
  const palette = makePalette();
  palette.open();
  const input = document.querySelector('.plexiscript-quick-open-input');
  assert.equal(document.activeElement === input, true, 'palette input holds focus on open');

  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(palette.isOpen(), false, 'Escape closes the palette');
  assert.equal(document.querySelector('.plexiscript-quick-open'), null, 'palette node is removed');
  assert.equal(document.activeElement === trigger, true, 'focus returns to the trigger');
  trigger.remove();
});

test('Escape from a result row also restores focus to the opener', () => {
  const trigger = withTrigger();
  const palette = makePalette();
  palette.open();
  const row = document.querySelector('.plexiscript-quick-open-row');
  assert.ok(row, 'result row rendered');
  row.focus();
  row.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(palette.isOpen(), false, 'Escape closes from a row');
  assert.equal(document.activeElement === trigger, true, 'focus returns to the opener from a row');
  trigger.remove();
});

test('close button restores focus; Tab dismissal does not force it back', () => {
  const trigger = withTrigger();
  const palette = makePalette();
  palette.open();
  document.querySelector('.plexiscript-quick-open .icon-btn').click();
  assert.equal(document.activeElement === trigger, true, 'close button returns focus to the trigger');

  palette.open();
  const input = document.querySelector('.plexiscript-quick-open-input');
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.equal(palette.isOpen(), false, 'Tab closes the palette');
  assert.equal(document.activeElement !== trigger, true, 'Tab leaves natural focus movement alone');
  trigger.remove();
});

test('no restoration when the opener is no longer connected', () => {
  const trigger = withTrigger();
  const palette = makePalette();
  palette.open();
  trigger.remove();
  const input = document.querySelector('.plexiscript-quick-open-input');
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(palette.isOpen(), false, 'Escape still closes');
  assert.equal(document.activeElement !== trigger, true, 'detached opener is not focused');
});
