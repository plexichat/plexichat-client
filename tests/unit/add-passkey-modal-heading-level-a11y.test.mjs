// Accessibility regression (WCAG 1.3.1 / 2.4.6): the Add Passkey dialog in the
// Settings > Security / Passkeys sub-page exposed its visible title as an <h4>
// while every sibling modal title in settings.html/app.html is an <h2>. That
// skipped heading level 3 and disagreed with the modal-title convention.
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/settings.html', import.meta.url);
const CSS_URL = new URL('../../src/css/components/modals.css', import.meta.url);

function html() { return readFileSync(HTML_URL, 'utf8'); }

function modalMarkup() {
  const src = html();
  const start = src.indexOf('<div id="add-passkey-modal"');
  assert.ok(start >= 0, 'settings.html must define the Add Passkey dialog');
  const end = src.indexOf('id="add-passkey-form"', start);
  assert.ok(end > start, 'Add Passkey dialog markup must be bounded');
  return src.slice(start, end);
}

test('Add Passkey dialog keeps labelled dialog semantics', () => {
  const tag = html().match(/<div[^>]*id="add-passkey-modal"[^>]*>/);
  assert.ok(tag, 'Add Passkey dialog element must exist');
  assert.match(tag[0], /role="dialog"/, 'dialog role retained');
  assert.match(tag[0], /aria-modal="true"/, 'modal semantics retained');
  assert.match(tag[0], /aria-labelledby="add-passkey-modal-title"/,
    'dialog remains labelled by the visible title');
});

test('Add Passkey modal title is an h2, not a level-skipping h4', () => {
  const markup = modalMarkup();
  assert.match(markup, /<h2 id="add-passkey-modal-title">Add a Passkey<\/h2>/,
    'visible title must be an h2');
  assert.doesNotMatch(markup, /<h4\b/, 'no h4 heading may remain in the dialog header');
  assert.doesNotMatch(html(), /<h4 id="add-passkey-modal-title">/,
    'bare h4 title must not remain anywhere in settings.html');
});

test('h2 matches the sibling modal-title convention without CSS retargeting', () => {
  const src = html();
  assert.match(src, /<h2 id="edit-modal-title">Edit<\/h2>/,
    'sibling settings modal title is h2');
  const css = readFileSync(CSS_URL, 'utf8');
  assert.doesNotMatch(css, /add-passkey-modal[^{}]*h4/,
    'no h4-specific modal selector is left behind');
});
