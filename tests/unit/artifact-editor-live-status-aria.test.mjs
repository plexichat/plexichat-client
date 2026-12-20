// Accessibility regression (WCAG 4.1.2 / 4.1.3): the artifact editor's retained
// live-status badge was painted with bare textContent writes and carried no
// role, accessible name or live region, so "Remote edit received" / "Saved
// locally" never reached assistive tech. Scalar/attribute assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HELPER_URL = new URL('../../src/js/artifact-editor-live-aria.js', import.meta.url);
const EDITOR_URL = new URL('../../src/js/artifact-editor.js', import.meta.url);
const { editorLiveStatusText, editorLiveStatusLabel, syncEditorLiveStatus } =
  await import(HELPER_URL);

function fakeNode() {
  const attrs = Object.create(null);
  return {
    textContent: null,
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
  };
}

test('live-status text and label mirror the painted status scalars', () => {
  assert.equal(editorLiveStatusText('Remote edit received'), 'Remote edit received');
  assert.equal(editorLiveStatusText('Saved locally'), 'Saved locally');
  assert.equal(editorLiveStatusText(null), '');
  assert.equal(editorLiveStatusText(undefined), '');
  assert.equal(editorLiveStatusLabel('Remote edit received'), 'Remote edit received');
});

test('syncing the retained badge installs role/name/live semantics', () => {
  const badge = fakeNode();
  assert.equal(syncEditorLiveStatus(badge, 'Remote edit received'), true);
  assert.equal(badge.textContent, 'Remote edit received');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
  assert.equal(badge.getAttribute('aria-label'), 'Remote edit received');
  assert.equal(syncEditorLiveStatus(null, 'Saved locally'), false);
});

test('clearing the badge removes the stale name but keeps the live region', () => {
  const badge = fakeNode();
  syncEditorLiveStatus(badge, 'Saved locally');
  syncEditorLiveStatus(badge, '');
  assert.equal(badge.textContent, '');
  assert.equal(badge.getAttribute('aria-label'), null, 'stale name must not linger');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
});

test('every live-status write path routes through the sync helper', () => {
  const editor = readFileSync(EDITOR_URL, 'utf8');
  assert.ok(
    /import \{[^}]*syncEditorLiveStatus[^}]*\} from "\.\/artifact-editor-live-aria\.js"/.test(editor),
    'editor imports the shared sync helper',
  );
  const writes = editor.match(/syncEditorLiveStatus\((?:badge|live),/g) || [];
  assert.ok(writes.length >= 3, 'markLive paint, fade clear and open reset all sync');
  assert.ok(!/badge\.textContent = who/.test(editor), 'no bare paint left in markLive');
});

test('identical status copy does not rewrite the polite live region', () => {
  function countingNode() {
    const attrs = Object.create(null);
    let text = null;
    let writes = 0;
    return {
      get textContent() { return text; },
      set textContent(v) { text = v; writes += 1; },
      get writeCount() { return writes; },
      setAttribute(k, v) { attrs[k] = String(v); },
      removeAttribute(k) { delete attrs[k]; },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
    };
  }

  const badge = countingNode();
  assert.equal(syncEditorLiveStatus(badge, 'Remote edit received'), true);
  assert.equal(badge.writeCount, 1, 'first paint writes the status text');
  assert.equal(badge.textContent, 'Remote edit received');
  assert.equal(badge.getAttribute('aria-live'), 'polite');

  // Repeated identical events must be a no-op: no re-announcement spam.
  assert.equal(syncEditorLiveStatus(badge, 'Remote edit received'), true);
  assert.equal(badge.writeCount, 1, 'identical copy must not rewrite the live region');
  assert.equal(badge.textContent, 'Remote edit received');

  // A genuinely different status still writes once.
  assert.equal(syncEditorLiveStatus(badge, 'Saved locally'), true);
  assert.equal(badge.writeCount, 2);
  assert.equal(badge.textContent, 'Saved locally');

  // After a clear, the same event is a fresh announcement again.
  assert.equal(syncEditorLiveStatus(badge, ''), true);
  assert.equal(badge.writeCount, 3);
  assert.equal(syncEditorLiveStatus(badge, 'Saved locally'), true);
  assert.equal(badge.writeCount, 4);
  assert.equal(badge.textContent, 'Saved locally');
  assert.equal(badge.getAttribute('role'), 'status');
});
