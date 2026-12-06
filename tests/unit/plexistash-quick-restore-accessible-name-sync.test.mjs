// Accessibility regression (WCAG 4.1.2 / 4.1.3): the retained one-click
// restore button repaints its visible text across idle/busy/success/error while
// its aria-label used to be painted once at creation, so assistive tech kept
// announcing the stale "Restore version N immediately" name. One helper now
// derives the text and name from the same state, and every update path routes
// through it. Scalar/attribute assertions on a plain stub: no happy-dom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeVersionId,
  quickRestoreText,
  quickRestoreAccessibleName,
  syncQuickRestoreButton,
} from '../../src/js/suite/apps/plexistash/quick-restore-aria.js';

const BUTTON_SRC = new URL('../../src/js/suite/apps/plexistash/quick-restore.js', import.meta.url);

function stubButton() {
  const attrs = Object.create(null);
  return {
    textContent: '',
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('version id normalizes to the spoken string', () => {
  assert.equal(normalizeVersionId({ id: 12 }), '12');
  assert.equal(normalizeVersionId({ id: 3 }), '3');
  assert.equal(normalizeVersionId({ id: null }), '');
  assert.equal(normalizeVersionId({}), '');
});

test('visible text follows the retained button state', () => {
  assert.equal(quickRestoreText('idle', 'Quick restore'), 'Quick restore');
  assert.equal(quickRestoreText('idle', 'Custom label'), 'Custom label');
  assert.equal(quickRestoreText('busy'), 'Restoring…');
  assert.equal(quickRestoreText('success'), 'Restored');
  assert.equal(quickRestoreText('error'), 'Retry restore');
});

test('accessible name stays in step with the visible state', () => {
  const version = { id: 12 };
  assert.equal(quickRestoreAccessibleName('idle', version), 'Restore version 12 immediately');
  assert.equal(quickRestoreAccessibleName('busy', version), 'Restoring version 12…');
  assert.equal(quickRestoreAccessibleName('success', version), 'Version 12 restored');
  assert.equal(quickRestoreAccessibleName('error', version), 'Retry restoring version 12');
  assert.equal(quickRestoreAccessibleName('idle', {}), 'Restore immediately');
  assert.equal(quickRestoreAccessibleName('success', {}), 'Restored');
});

test('sync paints text and name together on the same node', () => {
  const button = stubButton();
  const version = { id: 12 };
  assert.equal(syncQuickRestoreButton(button, version, 'idle', 'Quick restore'), true);
  assert.equal(button.textContent, 'Quick restore');
  assert.equal(button.getAttribute('aria-label'), 'Restore version 12 immediately');
  assert.equal(syncQuickRestoreButton(button, version, 'busy', 'Quick restore'), true);
  assert.equal(button.textContent, 'Restoring…');
  assert.equal(button.getAttribute('aria-label'), 'Restoring version 12…');
  assert.equal(syncQuickRestoreButton(button, version, 'success', 'Quick restore'), true);
  assert.equal(button.textContent, 'Restored');
  assert.equal(button.getAttribute('aria-label'), 'Version 12 restored');
  assert.equal(syncQuickRestoreButton(button, version, 'error', 'Quick restore'), true);
  assert.equal(button.textContent, 'Retry restore');
  assert.equal(button.getAttribute('aria-label'), 'Retry restoring version 12');
  assert.equal(syncQuickRestoreButton(null, version, 'idle'), false);
});

test('every quick-restore update path routes through the sync helper', () => {
  const src = readFileSync(BUTTON_SRC, 'utf8');
  assert.match(src, /import \{ syncQuickRestoreButton \} from ['"]\.\/quick-restore-aria\.js['"]/);
  assert.match(src, /syncQuickRestoreButton\(button, version, 'idle', label\)/);
  assert.match(src, /syncQuickRestoreButton\(button, version, 'busy', label\)/);
  assert.match(src, /syncQuickRestoreButton\(button, version, 'success', label\)/);
  assert.match(src, /syncQuickRestoreButton\(button, version, 'error', label\)/);
  assert.doesNotMatch(src, /button\.textContent\s*=/, 'no path paints text without syncing the name');
  assert.doesNotMatch(src, /setAttribute\(['"]aria-label['"]/, 'no path paints a stale name directly');
});
