// Accessibility regression (WCAG 4.1.2 / 4.1.3): the PlexiScript remote-presence
// badge was painted with a bare textContent write and carried no role,
// accessible name or live region, so collaborator join/leave counts never
// reached assistive tech. Scalar/attribute assertions only -- no happy-dom
// DOM deep-diff, no DOM library at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HELPER_URL = new URL('../../src/js/plexiscript/presence-badge-live-aria.js', import.meta.url);
const EDITOR_URL = new URL('../../src/js/plexiscript.js', import.meta.url);
const { normalizePeerCount, presenceBadgeLabel, syncPresenceBadge } = await import(HELPER_URL);

function fakeNode() {
  const attrs = Object.create(null);
  return {
    textContent: null,
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
  };
}

test('peer count and badge label derive from one normalized scalar', () => {
  assert.equal(normalizePeerCount(2), 2);
  assert.equal(normalizePeerCount(0), 0);
  assert.equal(normalizePeerCount('3'), 3);
  assert.equal(normalizePeerCount('x'), 0);
  assert.equal(presenceBadgeLabel(2, ['Ada', 'Bob']), '2 editing: Ada, Bob');
  assert.equal(presenceBadgeLabel(1, ['Ada']), '1 editing: Ada');
  assert.equal(presenceBadgeLabel(5, ['A', 'B', 'C', 'D', 'E']), '5 editing: A, B, C…');
});

test('syncing the retained badge installs role/name/live semantics', () => {
  const badge = fakeNode();
  assert.equal(syncPresenceBadge(badge, 2, ['Ada', 'Bob']), true);
  assert.equal(badge.textContent, '2 editing: Ada, Bob');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
  assert.equal(badge.getAttribute('aria-label'), '2 editing: Ada, Bob');
  assert.equal(syncPresenceBadge(null, 1, ['Ada']), false);
});

test('retained badge is re-named on every update, not just at creation', () => {
  const badge = fakeNode();
  syncPresenceBadge(badge, 1, ['Ada']);
  syncPresenceBadge(badge, 2, ['Ada', 'Bob']);
  assert.equal(badge.textContent, '2 editing: Ada, Bob');
  assert.equal(badge.getAttribute('aria-label'), '2 editing: Ada, Bob', 'stale name replaced');
  syncPresenceBadge(badge, 3, ['Ada', 'Bob', 'Cy']);
  assert.equal(badge.getAttribute('aria-label'), '3 editing: Ada, Bob, Cy');
});

test('every presence-badge write path routes through the sync helper', () => {
  const editor = readFileSync(EDITOR_URL, 'utf8');
  assert.ok(
    editor.includes("import { syncPresenceBadge } from './plexiscript/presence-badge-live-aria.js';"),
    'editor imports the shared sync helper',
  );
  assert.ok(/syncPresenceBadge\(badge, count, names\)/.test(editor),
    'renderPresenceBadge paints through the helper');
  assert.ok(!/badge\.textContent = count \+/.test(editor), 'no bare paint left');
});
