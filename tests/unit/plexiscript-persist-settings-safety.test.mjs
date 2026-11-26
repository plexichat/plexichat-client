// loadFromPayload() reads a JSON `source` that may originate from a shared or
// otherwise untrusted artifact and copies several editor settings straight
// into state. Those values reach CodeMirror tabSize and a CSS custom property,
// so poisoned types/values must be rejected or clamped instead of stored raw.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createPersist } from '../../src/js/plexiscript/persist.js';

function makePersist(overrides = {}) {
  const state = {
    files: [],
    activeFileId: null,
    language: 'plaintext',
    theme: 'plexidark',
    tabSize: 4,
    fontSize: 14,
    wordWrap: true,
    editor: null, // keep the CodeMirror setters out of this DOM-free test
    commits: [],
    ...overrides,
  };
  const ctx = {
    MODAL_ID: 'ps',
    SNAPSHOT_INTERVAL_MS: 1000,
    state,
    $: () => null,
    updateCursorPosition() {},
    applyTheme() {},
    syncContentBaseline() {},
    currentActiveFile() { return state.files[0] || null; },
    flushActiveFileContent() {},
    renderFileTabs() {},
    clearFileDirtyFlags() {},
    updateUndoButtons() {},
    updateStatusBar() {},
  };
  return { state, persist: createPersist(ctx) };
}

function load(settings) {
  const { state, persist } = makePersist();
  persist.loadFromPayload({
    source: JSON.stringify({ content: 'hello', filename: 'app.js', ...settings }),
  });
  return state;
}

test('loadFromPayload accepts ordinary, well-typed settings', () => {
  const state = load({
    language: 'javascript',
    theme: 'light',
    tab_size: 2,
    font_size: 16,
    word_wrap: false,
  });
  assert.equal(state.language, 'javascript');
  assert.equal(state.theme, 'light');
  assert.equal(state.tabSize, 2);
  assert.equal(state.fontSize, 16);
  assert.equal(state.wordWrap, false);
});

test('loadFromPayload rejects poisoned theme/language tokens', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const state = load({ theme: key, language: key });
    assert.equal(state.theme, 'plexidark', key);
    assert.equal(state.language, 'plaintext', key);
  }
  const objectState = load({ theme: { bad: true }, language: { bad: true } });
  assert.equal(objectState.theme, 'plexidark');
  assert.equal(objectState.language, 'plaintext');
  assert.equal({}.bad, undefined, 'untrusted payload must not pollute Object.prototype');
});

test('loadFromPayload clamps font size and tab size into safe ranges', () => {
  const injected = load({ font_size: '16px; background:url(https://evil.test/x)', tab_size: -50 });
  assert.equal(typeof injected.fontSize, 'number', 'poisoned font size must never land in state as a string');
  assert.equal(injected.fontSize, 14, 'unparseable font size is rejected, leaving the default');
  assert.equal(injected.tabSize, 1);

  const huge = load({ font_size: 1e9, tab_size: 1e9 });
  assert.equal(huge.fontSize, 72);
  assert.equal(huge.tabSize, 16);

  const numericString = load({ font_size: '18', tab_size: '8' });
  assert.equal(numericString.fontSize, 18);
  assert.equal(numericString.tabSize, 8);
});

test('loadFromPayload ignores wrong-typed word_wrap', () => {
  const state = load({ word_wrap: 'yes' });
  assert.equal(state.wordWrap, true, 'default wordWrap must be preserved');
  const state2 = load({ word_wrap: 1 });
  assert.equal(state2.wordWrap, true);
});
