// A11y regression (WCAG 4.1.2 / 2.4.6): the Server Notice modal in app.html
// declares role="dialog" + aria-modal="true" but used to take its accessible
// name from the dynamic <p id="shutdown-message"> status text while its
// visible title (<h2>Server Notice</h2>) had no id. Sibling static dialogs
// (e.g. add-passkey-modal) resolve their name from a visible heading through
// aria-labelledby. Link the visible heading, keeping a non-empty aria-label as
// a safe fallback, mirroring the shared openModal() helper.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const APP_URL = new URL('../../src/app.html', import.meta.url);
const SETTINGS_URL = new URL('../../src/settings.html', import.meta.url);
const html = (url) => readFileSync(url, 'utf8');

function tagFor(src, id) {
  const m = src.match(new RegExp('<div[^>]*id="' + id + '"[^>]*>'));
  assert.ok(m, id + ' dialog element must exist');
  return m[0];
}
function serverNoticeMarkup() {
  const src = html(APP_URL);
  const start = src.indexOf('id="server-shutdown-modal"');
  const end = src.indexOf('<!-- Emoji Picker -->', start);
  assert.ok(start >= 0 && end > start, 'Server Notice dialog markup must be bounded');
  return src.slice(start, end);
}

test('Server Notice dialog is modal and named from a heading with a fallback', () => {
  const tag = tagFor(html(APP_URL), 'server-shutdown-modal');
  assert.match(tag, /role="dialog"/, 'dialog role retained');
  assert.match(tag, /aria-modal="true"/, 'modal semantics retained');
  assert.match(tag, /aria-labelledby="shutdown-title"/,
    'dialog is labelled by its visible heading');
  assert.match(tag, /aria-label="Server Notice"/,
    'a non-empty aria-label remains as a safe fallback');
  assert.doesNotMatch(tag, /aria-labelledby="shutdown-message"/,
    'the dynamic status paragraph is no longer the dialog name');
});

test('the aria-labelledby target is the real visible h2, not the status p', () => {
  const markup = serverNoticeMarkup();
  assert.match(markup, /<h2 id="shutdown-title">Server Notice<\/h2>/,
    'visible title carries the label id');
  assert.match(markup, /<p id="shutdown-message">/,
    'the live status paragraph is still present');
  assert.ok(markup.indexOf('<h2 id="shutdown-title"') < markup.indexOf('<p id="shutdown-message">'),
    'the visible heading precedes the status text');
});

test('sibling static dialog resolves its name from a visible heading too', () => {
  const src = html(SETTINGS_URL);
  assert.match(tagFor(src, 'add-passkey-modal'), /aria-labelledby="add-passkey-modal-title"/,
    'sibling modal is labelled by its heading');
  assert.match(src, /<h2 id="add-passkey-modal-title">Add a Passkey<\/h2>/,
    'sibling label target is a real visible h2');
});
