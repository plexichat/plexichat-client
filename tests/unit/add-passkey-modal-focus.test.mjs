/**
 * A11y regression: the Add Passkey modal (#add-passkey-modal in settings.html)
 * used to carry no dialog role / aria-modal / accessible label, and
 * hideAddPasskeyModal() simply re-applied .hidden without returning focus to
 * the "Add Passkey" button that opened it. Keyboard and screen-reader users
 * were dropped back to <body> on dismissal. The modal now declares dialog
 * semantics, remembers its opener on open, and restores focus on every
 * dismissal. Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = new URL('../../src/settings.html', import.meta.url);
const SRC = new URL('../../src/js/settings/security/passkeys.js', import.meta.url);

function html() { return readFileSync(HTML, 'utf8'); }
function code() { return readFileSync(SRC, 'utf8'); }

function modalTag() {
  const match = html().match(/<div[^>]*id="add-passkey-modal"[^>]*>/);
  assert.ok(match, 'settings.html must define the #add-passkey-modal node');
  return match[0];
}

function fnBody(name) {
  const src = code();
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must be defined`);
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  assert.fail(`unterminated function ${name}`);
}

test('add-passkey-modal declares labelled dialog semantics', () => {
  const tag = modalTag();
  assert.match(tag, /role="dialog"/, 'modal exposes a dialog role');
  assert.match(tag, /aria-modal="true"/, 'modal is marked modal');
  assert.match(tag, /aria-labelledby="add-passkey-modal-title"/,
    'dialog is labelled by its heading');
  assert.match(html(), /id="add-passkey-modal-title"[^>]*>Add a Passkey</,
    'label target is the visible heading');
});

test('showAddPasskeyModal captures the opener before moving focus', () => {
  const body = fnBody('showAddPasskeyModal');
  const capture = body.search(/addPasskeyOpener\s*=\s*document\.activeElement/);
  const focus = body.search(/passkey-device-name'\)\.focus\(\)/);
  assert.notEqual(capture, -1, 'open captures the currently focused element');
  assert.notEqual(focus, -1, 'open still focuses the first field');
  assert.ok(capture < focus, 'opener is captured before focus moves into the dialog');
});

test('hideAddPasskeyModal restores focus to the opener', () => {
  const body = fnBody('hideAddPasskeyModal');
  assert.match(body, /addPasskeyOpener/, 'close reads the stored opener');
  assert.match(body, /\.focus\(\)/, 'close moves focus back');
  assert.match(body, /add-passkey-btn/, 'close falls back to the Add Passkey trigger');
});
