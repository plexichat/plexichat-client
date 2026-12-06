/**
 * A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.3): PlexiStash's inline rename
 * editor showed "Enter a name before saving." in a polite, unlinked status
 * hint. The offending input carried aria-invalid and kept focus, but the
 * visible reason had no id and was never associated via aria-describedby, and
 * it was announced as a polite status rather than an alert. The invalid path
 * now routes through the shared form-field-errors helper: flag aria-invalid,
 * link + assertively announce the reason, focus the editor and clear on the
 * first correction. Scalar/attribute assertions only — happy-dom DOM objects
 * are never deep-diffed (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const dialogsSrc = readFileSync(
  new URL('../../src/js/suite/apps/plexistash/dialogs.js', import.meta.url),
  'utf8',
);

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;

const { createInlineRename } = await import('../../src/js/suite/apps/plexistash/dialogs.js');

function submit(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

test('inline rename validation reuses the shared field-error helper', () => {
  assert.ok(
    dialogsSrc.includes("from '../../../app/form-field-errors.js'"),
    'dialogs.js must import the shared field-error helper',
  );
  assert.ok(dialogsSrc.includes('flagFieldError(input.id, hint.id,'),
    'an empty name must flag + link the editor to its visible reason');
  assert.ok(dialogsSrc.includes('clearFieldError(input.id, hint.id)'),
    'a corrected or cancelled rename must clear stale invalid state');
});

test('an empty name is linked, announced and focused on the offending input', () => {
  const form = createInlineRename({ value: 'old', label: 'Item name' });
  document.body.appendChild(form);
  try {
    const input = form.querySelector('input');
    const error = document.getElementById('plexistash-file-rename-error');
    assert.ok(error, 'an in-context error node exists');
    input.value = '   ';
    submit(form);

    assert.equal(input.getAttribute('aria-invalid'), 'true', 'editor flagged invalid');
    assert.match(error.textContent, /enter a name/i, 'visible reason says what to fix');
    assert.equal(error.getAttribute('role'), 'alert', 'reason is announced as an error');
    assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive live policy');
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), true, 'aria-describedby links the visible reason');
    assert.equal(document.activeElement === input, true, 'focus stays on the invalid field');
  } finally {
    form.remove();
  }
});

test('correcting the name clears the link, invalid state and message', () => {
  const form = createInlineRename({ value: 'old', label: 'Item name' });
  document.body.appendChild(form);
  try {
    const input = form.querySelector('input');
    const error = document.getElementById('plexistash-file-rename-error');
    input.value = '';
    submit(form);
    assert.equal(input.getAttribute('aria-invalid'), 'true');

    input.value = 'valid.txt';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(error.textContent, '', 'message cleared on correction');
    assert.equal(input.hasAttribute('aria-invalid'), false, 'invalid state removed');
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), false, 'aria-describedby link removed');
  } finally {
    form.remove();
  }
});
