/**
 * A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the PlexiScript VCS
 * commit-message editor reported an invalid message only through an
 * unassociated role="alert" span. The textarea kept no aria-invalid, no
 * aria-describedby link to the visible reason, and a rejected commit left
 * focus on the button. Both validation paths now route through the shared
 * form-field-errors helper (flag / link / announce / focus / clear). Scalar
 * source and attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const vcsSrc = readFileSync(
  process.env.PLEXICHAT_VCS_WORKBENCH_JS
    || new URL('../../src/js/plexiscript/vcs-workbench.js', import.meta.url),
  'utf8',
);

test('VCS commit validation reuses the shared field-error helper', () => {
  assert.ok(
    vcsSrc.includes("from '../app/form-field-errors.js'"),
    'vcs-workbench.js must import the shared field-error helper',
  );
  assert.ok(vcsSrc.includes('id="ps-vcs-commit-message"'), 'the editor control needs a stable id');
  assert.ok(vcsSrc.includes('id="ps-vcs-commit-error"'), 'the visible reason needs a stable id');
  assert.ok(
    vcsSrc.includes('flagFieldError(MESSAGE_INPUT_ID, MESSAGE_ERROR_ID, validation.error)'),
    'an invalid commit must flag + link the editor to its visible reason',
  );
  assert.ok(
    vcsSrc.includes('clearFieldError(MESSAGE_INPUT_ID, MESSAGE_ERROR_ID)'),
    'a corrected message must clear stale invalid state',
  );
  assert.ok(
    !/errorEl\.textContent = validation\.error/.test(vcsSrc),
    'the invalid path must not write only a bare, unlinked alert',
  );
});

test('the shared helper wires aria-invalid, aria-describedby, alert, focus and clearing', () => {
  const win = new Window({ url: 'https://plexichat.example/plexiscript.html' });
  globalThis.window = win;
  globalThis.document = win.document;
  document.body.innerHTML = `
    <textarea id="ps-vcs-commit-message"></textarea>
    <span class="ps-vcs-error" id="ps-vcs-commit-error" role="alert"></span>`;

  return import('../../src/js/app/form-field-errors.js?plexiscript-vcs-field-error')
    .then(({ flagFieldError, clearFieldError }) => {
      const input = document.getElementById('ps-vcs-commit-message');
      const error = document.getElementById('ps-vcs-commit-error');
      flagFieldError(input.id, error.id, 'Enter a commit message.');
      assert.equal(input.getAttribute('aria-invalid'), 'true', 'the editor must be flagged invalid');
      assert.ok(
        (input.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
        'aria-describedby must resolve to the visible inline reason',
      );
      assert.equal(error.textContent, 'Enter a commit message.', 'the reason must be visible');
      assert.equal(error.getAttribute('role'), 'alert', 'the reason must be announced');
      assert.ok(document.activeElement === input, 'focus must land on the failing control');

      input.value = 'fix parser';
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
      assert.equal(error.textContent, '', 'correction clears the visible reason');
      assert.equal(input.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
      assert.ok(
        !(input.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
        'correction removes the aria-describedby link',
      );

      clearFieldError(input.id, error.id);
      assert.equal(input.hasAttribute('aria-invalid'), false, 'clear is idempotent');
    });
});
