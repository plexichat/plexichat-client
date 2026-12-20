// Accessibility regression (WCAG 4.1.3): the artifact editor's retained save
// status badge is a polite live region, but markDirty() runs on every local
// keystroke and applyRemoteContent() on every remote op, so the same copy
// ("Unsaved changes" / "Saved" / "Synced") was assigned over and over. An
// identical textContent assignment still replaces the region's text node and
// is re-announced; the badge also lacked aria-atomic. Every write now goes
// through one gated helper. Scalar/attribute assertions only -- no happy-dom
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HELPERS = new URL('../../src/js/artifact-editor-live-aria.js', import.meta.url);
const EDITOR = new URL('../../src/js/artifact-editor.js', import.meta.url);
const {
  editorSaveStatusText,
  syncEditorSaveStatus,
} = await import(HELPERS);

function countingBadge() {
  const attrs = Object.create(null);
  let text = '';
  let writes = 0;
  return {
    get textContent() { return text; },
    set textContent(value) { text = String(value); writes += 1; },
    get textWrites() { return writes; },
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
  };
}

test('save-status markup declares a named polite atomic status region', () => {
  const source = readFileSync(EDITOR, 'utf8');
  assert.match(
    source,
    /id="\$\{MODAL_ID\}-status"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/,
    'the retained save badge is an atomic polite status region',
  );
});

test('save-status text normalizes untrusted values to the painted copy', () => {
  assert.equal(editorSaveStatusText('Unsaved changes'), 'Unsaved changes');
  assert.equal(editorSaveStatusText('Saved'), 'Saved');
  assert.equal(editorSaveStatusText(null), '');
  assert.equal(editorSaveStatusText(undefined), '');
  assert.equal(editorSaveStatusText(7), '');
});

test('syncing the retained save badge installs role/live/atomic semantics', () => {
  const badge = countingBadge();
  assert.equal(syncEditorSaveStatus(badge, 'Saved'), true);
  assert.equal(badge.textContent, 'Saved');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
  assert.equal(syncEditorSaveStatus(null, 'Saved'), false);
});

test('identical save-status copies never rewrite the live region', () => {
  const badge = countingBadge();
  // markDirty() fires on every keystroke while the badge already says the
  // same thing: none of those writes may reach the live region.
  for (let i = 0; i < 25; i += 1) syncEditorSaveStatus(badge, 'Unsaved changes');
  assert.equal(badge.textWrites, 1, 'one paint for an unchanged dirty status');
  assert.equal(badge.textContent, 'Unsaved changes');

  // A save transition is a real change and paints exactly once...
  syncEditorSaveStatus(badge, 'Saved');
  assert.equal(badge.textWrites, 2);
  // ...while repeated remote "Synced" frames for the same op stay silent.
  syncEditorSaveStatus(badge, 'Synced');
  syncEditorSaveStatus(badge, 'Synced');
  syncEditorSaveStatus(badge, 'Synced');
  assert.equal(badge.textWrites, 3);
  assert.equal(badge.textContent, 'Synced');

  // Going back to dirty after a save is a fresh announcement again.
  syncEditorSaveStatus(badge, 'Unsaved changes');
  assert.equal(badge.textWrites, 4);
});

test('every save-status write path routes through the gated helper', () => {
  const source = readFileSync(EDITOR, 'utf8');
  const writes = source.match(/syncEditorSaveStatus\(badge,/g) || [];
  assert.ok(writes.length >= 4, 'dirty, saved, synced and open reset all sync');
  assert.ok(
    !/badge\.textContent = "(?:Unsaved changes|Saved|Synced)"/.test(source),
    'no bare save-status paint left',
  );
  assert.ok(
    !/badge\.textContent = state\.readOnly/.test(source),
    'the open reset paints through the helper too',
  );
});
