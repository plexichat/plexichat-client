/**
 * A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the PlexiScript inline file
 * rename reported an invalid name only through an error toast. The editor
 * input kept no aria-invalid, no aria-describedby link to the visible reason
 * and no error node in context. The invalid path now routes through the
 * shared form-field-errors helper (flag / link / announce / focus /
 * clear-on-correction); the toast copy is untouched. Scalar source and
 * attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const projectFilesSrc = readFileSync(
  process.env.PLEXICHAT_PROJECT_FILES_JS
    || new URL('../../src/js/plexiscript/project-files.js', import.meta.url),
  'utf8',
);

function renameBody() {
  const start = projectFilesSrc.indexOf('function beginInlineRename(id, tab)');
  assert.ok(start >= 0, 'beginInlineRename must exist');
  const end = projectFilesSrc.indexOf('function applyRename(id, name)', start);
  assert.ok(end > start, 'applyRename must follow the rename editor');
  return projectFilesSrc.slice(start, end);
}

test('inline rename validation reuses the shared field-error helper', () => {
  assert.ok(
    projectFilesSrc.includes('from "../app/form-field-errors.js"'),
    'project-files.js must import the shared field-error helper',
  );
  const body = renameBody();
  assert.ok(
    body.includes('flagFieldError(input.id, renameError.id, check.error)'),
    'an invalid name must flag + link the editor to its visible reason',
  );
  assert.ok(
    body.includes('clearFieldError(input.id, renameError.id)'),
    'a corrected name must clear stale invalid state',
  );
  assert.ok(
    body.includes('window.showToast(check.error, "error")'),
    'the toast copy must be kept',
  );
  assert.ok(
    !/if \(!check\.valid\) \{[\s\S]*?window\.showToast\(check\.error[^;]*\);\s*input\.focus\(\)/.test(body),
    'the invalid path must not rely on a bare toast + focus alone',
  );
});

test('the inline rename editor renders an in-context field-error node', () => {
  const body = renameBody();
  assert.ok(body.includes('renameError.id = "plexiscript-file-rename-error"'));
  assert.ok(body.includes('renameError.className = "plexiscript-file-tab-error"'));
  assert.ok(body.includes('input.id = "plexiscript-file-rename-input"'));
  assert.ok(body.includes('input.parentNode.insertBefore(renameError, input.nextSibling)'));
});

test('the shared helper wires aria-invalid, aria-describedby, alert, focus and clearing', () => {
  const win = new Window({ url: 'https://plexichat.example/plexiscript.html' });
  globalThis.window = win;
  globalThis.document = win.document;
  document.body.innerHTML = `
    <input type="text" id="plexiscript-file-rename-input">
    <small class="plexiscript-file-tab-error" id="plexiscript-file-rename-error"></small>`;

  return import('../../src/js/app/form-field-errors.js?plexiscript-rename-field-error')
    .then(({ flagFieldError, clearFieldError }) => {
      const input = document.getElementById('plexiscript-file-rename-input');
      const error = document.getElementById('plexiscript-file-rename-error');
      flagFieldError(input.id, error.id, 'File name cannot be empty.');
      assert.equal(input.getAttribute('aria-invalid'), 'true', 'the editor must be flagged invalid');
      assert.ok(
        (input.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
        'aria-describedby must resolve to the visible inline reason',
      );
      assert.equal(error.textContent, 'File name cannot be empty.', 'the reason must be visible');
      assert.equal(error.getAttribute('role'), 'alert', 'the reason must be announced');
      assert.ok(document.activeElement === input, 'focus must land on the failing control');

      input.value = 'app.js';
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
