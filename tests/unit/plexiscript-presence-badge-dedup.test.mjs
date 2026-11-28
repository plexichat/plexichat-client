// Accessibility regression (WCAG 4.1.3 Status Messages): the retained
// PlexiScript presence badge is a polite live region repainted on every remote
// cursor packet. Most packets leave the peer set unchanged, so the same label
// was rewritten each time and re-announced. An identical-copy gate now keeps
// the region silent until the copy actually changes. Plain object stubs and
// scalar/attribute assertions only -- no DOM library, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HELPER_URL = new URL('../../src/js/plexiscript/presence-badge-live-aria.js', import.meta.url);
const EDITOR_URL = new URL('../../src/js/plexiscript.js', import.meta.url);
const {
  normalizePeerCount,
  presenceBadgeLabel,
  needsPresenceBadgeCopy,
  syncPresenceBadge,
} = await import(HELPER_URL);

function stubBadge() {
  const attrs = Object.create(null);
  let text = '';
  let writes = 0;
  return {
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    get textContent() { return text; },
    set textContent(v) { text = String(v); writes += 1; },
    get textWrites() { return writes; },
  };
}

test('presence label is a stable scalar for an unchanged peer set', () => {
  assert.equal(normalizePeerCount(2), 2);
  assert.equal(presenceBadgeLabel(2, ['Ada', 'Bob']), '2 editing: Ada, Bob');
  assert.equal(presenceBadgeLabel(2, ['Ada', 'Bob']), '2 editing: Ada, Bob');
});

test('gate is false only for an already-announced identical copy', () => {
  const badge = stubBadge();
  assert.equal(needsPresenceBadgeCopy(null, 'x'), false);
  assert.equal(needsPresenceBadgeCopy(badge, '2 editing: Ada, Bob'), true);
  badge.textContent = '2 editing: Ada, Bob';
  assert.equal(needsPresenceBadgeCopy(badge, '2 editing: Ada, Bob'), false);
  assert.equal(needsPresenceBadgeCopy(badge, '3 editing: Ada, Bob, Cy'), true);
});

test('repeated identical presence packets write the live region once', () => {
  const badge = stubBadge();
  assert.equal(syncPresenceBadge(badge, 2, ['Ada', 'Bob']), true);
  assert.equal(badge.textContent, '2 editing: Ada, Bob');
  assert.equal(badge.textWrites, 1);
  for (let i = 0; i < 25; i += 1) {
    assert.equal(syncPresenceBadge(badge, 2, ['Ada', 'Bob']), true);
  }
  assert.equal(badge.textContent, '2 editing: Ada, Bob');
  assert.equal(badge.textWrites, 1, 'identical copy never re-announces');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
  assert.equal(badge.getAttribute('aria-label'), '2 editing: Ada, Bob');
});

test('a changed peer set still repaints text and accessible name once', () => {
  const badge = stubBadge();
  syncPresenceBadge(badge, 2, ['Ada', 'Bob']);
  syncPresenceBadge(badge, 3, ['Ada', 'Bob', 'Cy']);
  assert.equal(badge.textContent, '3 editing: Ada, Bob, Cy');
  assert.equal(badge.textWrites, 2);
  assert.equal(badge.getAttribute('aria-label'), '3 editing: Ada, Bob, Cy');
  assert.equal(syncPresenceBadge(null, 1, ['Ada']), false);
});

test('every presence render still routes through the gated helper', () => {
  const editor = readFileSync(EDITOR_URL, 'utf8');
  assert.ok(editor.includes("import { syncPresenceBadge } from './plexiscript/presence-badge-live-aria.js';"));
  assert.match(editor, /syncPresenceBadge\(badge, count, names\)/);
});
