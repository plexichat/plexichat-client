// A11y regression (WCAG 4.1.3 Status Messages): the Create Poll form's inline
// #create-poll-error node carries the only feedback for a failed async submit
// (the handler awaits window.sendMessage). Its validation failures were written
// into a plain <div> purely visually via textContent, with no role=alert and no
// aria-live, so screen readers never heard them. The node now ships assertive
// alert semantics in app.html. Scalar / attribute assertions on raw source
// bytes only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appHtml = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const initJs = readFileSync(new URL('../../src/js/app/init.js', import.meta.url), 'utf8');

function openingTag(html, id) {
  const at = html.indexOf(`id="${id}"`);
  assert.notEqual(at, -1, `#${id} must exist in the markup`);
  const start = html.lastIndexOf('<', at);
  const end = html.indexOf('>', at);
  assert.ok(start >= 0 && end > at, `#${id} must sit inside an element tag`);
  return html.slice(start, end + 1);
}

test('create-poll-error ships as an assertive live region', () => {
  const tag = openingTag(appHtml, 'create-poll-error');
  assert.match(tag, /role="alert"/, '#create-poll-error must be an alert region');
  assert.match(tag, /aria-live="assertive"/, '#create-poll-error must be announced assertively');
  assert.doesNotMatch(tag, /aria-live="off"/, 'the live region must not be silenced');
});

test('create-poll-error has exactly one role and one aria-live', () => {
  const tag = openingTag(appHtml, 'create-poll-error');
  assert.equal((tag.match(/\brole\s*=/gi) || []).length, 1, 'exactly one role attribute');
  assert.equal((tag.match(/\baria-live\s*=/gi) || []).length, 1, 'exactly one aria-live attribute');
});

test('the announced node still receives the async poll-submit errors', () => {
  assert.match(initJs, /createPollForm\?\.addEventListener\(['"]submit['"],\s*async/,
    'poll submit is an async action');
  assert.match(initJs, /await window\.sendMessage\(/,
    'the submit performs the async poll round-trip');
  assert.match(initJs, /const pollError = document\.getElementById\(['"]create-poll-error['"]\)/,
    'the handler resolves the announced inline node');
  assert.match(initJs, /pollError\.textContent = ['"]Question is required['"]/,
    'validation failure copy is written inline');
  assert.match(initJs, /pollError\.textContent = ['"]Add at least 2 options['"]/,
    'option-count failure copy is written inline');
  assert.match(initJs, /pollError\.textContent = ['"]Duration must be between 1 and 168 hours['"]/,
    'duration failure copy is written inline');
});
