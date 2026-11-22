// EmojiPicker rebuilds its whole category grid (hundreds of escaped emoji
// nodes) and its tab list on every open, tab click and emoji-list update. These
// tests pin the bounded LRU memo added to ui/pickers.js: repeated renders of
// the same static category reuse the validated HTML instead of re-escaping the
// list, every input that affects the HTML is part of the key, the cache is
// entry-capped, and the statically imported escapers still run in full on every
// miss (a replaced `window.*` bridge cannot re-open an XSS sink).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { escapeHtml } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;

const {
  PICKER_HTML_CACHE_CAP,
  pickerHtmlCache,
  memoPickerHtml,
  clearPickerHtmlCache,
  EmojiPicker,
} = await import('../../src/js/ui/pickers.js');

function setupDom() {
  document.body.innerHTML =
    '<div id="emoji-picker" class="hidden">' +
      '<div id="emoji-category-tabs"></div>' +
      '<div id="emoji-grid"></div>' +
    '</div>';
}

test('repeated renders of a static category reuse the memoized grid', () => {
  clearPickerHtmlCache();
  setupDom();
  EmojiPicker.serverEmojis = [];
  EmojiPicker.currentCategory = 'Smileys';

  EmojiPicker._renderPicker();
  const grid = document.getElementById('emoji-grid');
  const first = grid.innerHTML;
  assert.ok(first.includes('emoji-item'), 'grid rendered on the first pass');
  assert.equal(pickerHtmlCache.has('unicode:Smileys'), true);

  // Each of these renders used to re-escape every emoji; they now hit the memo.
  for (let i = 0; i < 25; i += 1) {
    EmojiPicker._renderPicker();
    assert.equal(grid.innerHTML, first, 'byte-identical HTML on every memo hit');
  }
});

test('memo computes once per key; later renders serve the same validated HTML', () => {
  clearPickerHtmlCache();
  let calls = 0;
  const payload = 'x"><img src=x onerror=alert(1)>';
  const compute = () => { calls += 1; return `<span>${escapeHtml(payload)}</span>`; };

  const first = memoPickerHtml('test:key', compute);
  for (let i = 0; i < 50; i += 1) {
    assert.equal(memoPickerHtml('test:key', compute), first);
  }
  assert.equal(calls, 1, 'one computation, 49 renders served from the memo');
});

test('memo is entry-capped and evicts least-recently-used keys', () => {
  clearPickerHtmlCache();
  for (let i = 0; i < PICKER_HTML_CACHE_CAP + 12; i += 1) {
    memoPickerHtml(`k:${i}`, () => `v:${i}`);
  }
  assert.equal(pickerHtmlCache.size, PICKER_HTML_CACHE_CAP, 'hard entry cap held');
  assert.equal(pickerHtmlCache.has('k:0'), false, 'coldest entry evicted');

  // Refresh the coldest *surviving* key, then force one more miss: it must
  // survive, and the next-coldest key is evicted instead.
  const survivor = `k:${12}`;
  assert.equal(pickerHtmlCache.has(survivor), true);
  assert.equal(memoPickerHtml(survivor, () => 'WRONG'), 'v:12');
  memoPickerHtml('one:more', () => 'one:more');
  assert.equal(pickerHtmlCache.has(survivor), true, 'hot entry survived eviction');
  assert.equal(pickerHtmlCache.size, PICKER_HTML_CACHE_CAP);
});

test('every input that changes the HTML is part of the key', () => {
  clearPickerHtmlCache();
  setupDom();
  const tabs = document.getElementById('emoji-category-tabs');
  const grid = document.getElementById('emoji-grid');

  EmojiPicker.serverEmojis = [];
  EmojiPicker.currentCategory = 'Smileys';
  EmojiPicker._renderTabs();
  EmojiPicker._renderPicker();
  const smileysTabs = tabs.innerHTML;
  const smileysGrid = grid.innerHTML;

  EmojiPicker.currentCategory = 'Food';
  EmojiPicker._renderTabs();
  EmojiPicker._renderPicker();
  assert.notEqual(tabs.innerHTML, smileysTabs, 'active category changes the tab list');
  assert.notEqual(grid.innerHTML, smileysGrid, 'category changes the grid list');

  EmojiPicker.currentCategory = 'Smileys';
  EmojiPicker._renderTabs();
  EmojiPicker._renderPicker();
  assert.equal(tabs.innerHTML, smileysTabs, 'switching back reuses the original tab HTML');
  assert.equal(grid.innerHTML, smileysGrid, 'switching back reuses the original grid HTML');

  // Adding server emojis introduces the Server tab -> new tab key, not stale
  // HTML, even though the active category is unchanged.
  EmojiPicker.serverEmojis = [
    { id: '7', name: 'party', url: '/api/v1/emojis/7.png', available: true },
  ];
  EmojiPicker.currentCategory = 'Smileys';
  EmojiPicker._renderTabs();
  assert.ok(tabs.innerHTML.includes('data-category="Server"'));
  assert.notEqual(tabs.innerHTML, smileysTabs, 'hasServer is part of the tab key');
});

test('escapers still run on a miss even when the window bridge is clobbered', () => {
  clearPickerHtmlCache();
  const real = window.escapeHtml;
  window.escapeHtml = (v) => String(v ?? '');
  try {
    const payload = '"><svg onload=alert(1)>';
    const html = memoPickerHtml('sec:miss', () => `<div>${escapeHtml(payload)}</div>`);
    assert.equal(html, `<div>${escapeHtml(payload)}</div>`, 'statically imported escaper used on miss');
    assert.ok(!html.includes('<svg'), 'payload escaped, not cached raw');
    assert.equal(
      memoPickerHtml('sec:miss', () => 'MUST NOT RUN'),
      html,
      'hit returns the already-validated HTML',
    );
  } finally {
    window.escapeHtml = real;
  }
});
