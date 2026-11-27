/**
 * A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.3): the PlexiStash share panel's
 * "Grant access" form reported a missing selection only through a toast. The
 * offending user-search field was never flagged aria-invalid, had no
 * aria-describedby link to any visible reason and kept focus on the button.
 * The invalid path now routes through the shared form-field-errors helper
 * (flag / link / announce / focus / clear) while keeping the original toast.
 * Scalar source and attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const workspaceSrc = readFileSync(
  new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
  'utf8',
);

test('the share grant validation reuses the shared field-error helper', () => {
  assert.ok(
    workspaceSrc.includes("from '../../../app/form-field-errors.js'"),
    'workspace.js must import the shared field-error helper',
  );
  assert.ok(
    workspaceSrc.includes("searchInput.id = 'plexistash-share-search';"),
    'the user-search control needs a stable id',
  );
  assert.ok(
    workspaceSrc.includes("searchError.id = 'plexistash-share-search-error';"),
    'the visible reason needs a stable id',
  );
  assert.ok(
    workspaceSrc.includes("clearFieldError('plexistash-share-search', 'plexistash-share-search-error');"),
    'a picked/corrected user must clear stale invalid state',
  );
  assert.match(
    workspaceSrc,
    /flagFieldError\(\s*'plexistash-share-search',\s*'plexistash-share-search-error',\s*'Search for and select a user first',/,
    'the invalid grant must flag + link the search field to its visible reason',
  );
  assert.ok(
    workspaceSrc.includes("window.showToast('Search for and select a user first', 'warning');"),
    'the existing toast copy is retained',
  );
});

test('the shared helper flags, links, announces, focuses and clears', async () => {
  const win = new Window({ url: 'https://plexichat.example/' });
  globalThis.window = win;
  globalThis.document = win.document;
  document.body.innerHTML = `
    <input id="plexistash-share-search" type="text" role="combobox">
    <div id="plexistash-share-search-error"></div>`;

  const { flagFieldError, clearFieldError } = await import(
    '../../src/js/app/form-field-errors.js?plexistash-share-field-error'
  );
  const input = document.getElementById('plexistash-share-search');
  const error = document.getElementById('plexistash-share-search-error');

  flagFieldError(input.id, error.id, 'Search for and select a user first');
  assert.equal(input.getAttribute('aria-invalid'), 'true', 'the search field is flagged invalid');
  assert.ok(
    (input.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
    'aria-describedby resolves to the visible reason',
  );
  assert.equal(error.textContent, 'Search for and select a user first', 'the reason is visible');
  assert.equal(error.getAttribute('role'), 'alert', 'the reason is announced as an error');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive live policy');
  assert.equal(document.activeElement, input, 'focus lands on the offending search field');

  input.value = 'alex';
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(error.textContent, '', 'typing clears the visible reason');
  assert.equal(input.hasAttribute('aria-invalid'), false, 'typing clears aria-invalid');
  assert.ok(
    !(input.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
    'typing removes the aria-describedby link',
  );

  clearFieldError(input.id, error.id);
  assert.equal(input.hasAttribute('aria-invalid'), false, 'clear is idempotent');
});
