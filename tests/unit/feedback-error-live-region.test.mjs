// A11y regression (WCAG 4.1.3 Status Messages): the Settings -> Feedback form
// writes submit failures into a plain <div id="feedback-error"> with no live
// region, so assistive tech is never told the submission failed. The container
// must carry role="alert" (an assertive live region) so its text is announced
// once when it changes. Registration errors already have a live role on
// #error-message plus focus + aria-describedby to an inline .field-error, so
// this change adds no second announcement channel there.
// Scalar/attribute assertions on raw source bytes -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (envName, rel) => readFileSync(
  process.env[envName] || new URL(rel, import.meta.url), 'utf8',
);
const settingsHtml = read('PLEXICHAT_SETTINGS_HTML', '../../src/settings.html');
const feedbackJs = read('PLEXICHAT_FEEDBACK_JS', '../../src/js/settings/feedback/index.js');
const registerHtml = read('PLEXICHAT_REGISTER_HTML', '../../src/register.html');
const registerJs = read('PLEXICHAT_REGISTER_JS', '../../src/js/register.js');

function openingTag(html, id) {
  const at = html.indexOf(`id="${id}"`);
  assert.notEqual(at, -1, `#${id} must exist in the markup`);
  const start = html.lastIndexOf('<', at);
  const end = html.indexOf('>', at);
  assert.ok(start >= 0 && end > at, `#${id} must sit inside an element tag`);
  return html.slice(start, end + 1);
}

test('feedback error container is an assertive live region', () => {
  const tag = openingTag(settingsHtml, 'feedback-error');
  assert.match(tag, /role="alert"|aria-live="assertive"/,
    '#feedback-error must be announced assertively on submit failure');
  assert.doesNotMatch(tag, /aria-live="off"/, 'the live region must not be silenced');
});

test('feedback JS writes failure text into that live container', () => {
  assert.match(feedbackJs, /getElementById\(['"]feedback-error['"]\)/,
    'the feedback module must resolve #feedback-error');
  assert.match(feedbackJs, /error\.textContent\s*=/,
    'failure text is written with textContent into #feedback-error');
  assert.match(feedbackJs, /showFeedbackError\(result\.error\.message/,
    'an API error message reaches the live container');
  assert.match(feedbackJs, /showFeedbackError\(['"]Failed to submit feedback/,
    'a thrown/network failure reaches the live container');
});

test('register errors are announced without layering on a redundant live region', () => {
  const tag = openingTag(registerHtml, 'error-message');
  const live = /role="alert"|aria-live="assertive"|aria-live="polite"/.test(tag);
  const focusLinked = /aria-describedby/.test(registerJs) && /\.focus\(\)/.test(registerJs);
  assert.equal(live || focusLinked, true,
    'register failures must reach assistive tech (live role or focus + aria-describedby)');
  assert.doesNotMatch(tag, /aria-live="polite"/,
    'no extra polite live region may be layered onto the register banner');
  assert.match(registerJs, /aria-describedby/,
    'the inline error stays linked to the field');
  assert.match(registerJs, /\.focus\(\)/,
    'focus still moves to the invalid field');
  assert.match(registerJs, /field-error/,
    'the inline .field-error text is still rendered');
});
