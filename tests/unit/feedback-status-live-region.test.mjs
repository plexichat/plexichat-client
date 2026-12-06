// A11y regression (WCAG 4.1.3 Status Messages): the Settings -> Feedback
// status line (#feedback-status) is the sole inline feedback for the async
// GET /feedback/status round-trip (disabled / rate-limited / submissions count)
// and is refreshed after a successful async feedback submit. It used to be a
// plain <div class="feedback-status"> with no role and no aria-live, so the
// outcome was never announced to screen readers. It is now a polite status
// region. Scalar / attribute assertions on raw source bytes only; no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (envName, rel) => readFileSync(
  process.env[envName] || new URL(rel, import.meta.url), 'utf8',
);
const settingsHtml = read('PLEXICHAT_SETTINGS_HTML', '../../src/settings.html');
const feedbackJs = read('PLEXICHAT_FEEDBACK_JS', '../../src/js/settings/feedback/index.js');

function openingTag(html, id) {
  const at = html.indexOf(`id="${id}"`);
  assert.notEqual(at, -1, `#${id} must exist in the markup`);
  const start = html.lastIndexOf('<', at);
  const end = html.indexOf('>', at);
  assert.ok(start >= 0 && end > at, `#${id} must sit inside an element tag`);
  return html.slice(start, end + 1);
}

test('feedback status container is a polite live region', () => {
  const tag = openingTag(settingsHtml, 'feedback-status');
  assert.match(tag, /role="status"/, '#feedback-status must be a status region');
  assert.match(tag, /aria-live="polite"/, '#feedback-status must be announced politely');
  assert.doesNotMatch(tag, /aria-live="off"/, 'live region must not be silenced');
});

test('the status node has exactly one role and one aria-live', () => {
  const tag = openingTag(settingsHtml, 'feedback-status');
  assert.equal((tag.match(/\brole\s*=/gi) || []).length, 1, 'exactly one role attribute');
  assert.equal((tag.match(/\baria-live\s*=/gi) || []).length, 1, 'exactly one aria-live attribute');
});

test('the announced node carries async status and submit feedback', () => {
  assert.match(feedbackJs, /async function loadFeedbackStatus\(/, 'status load is async');
  assert.match(
    feedbackJs,
    /await PlexiAPI\.request\(['"]GET['"],\s*['"]\/feedback\/status['"]\)/,
    'status is read from the server',
  );
  assert.match(feedbackJs, /getElementById\(['"]feedback-status['"]\)/, 'the status node is resolved');
  assert.match(feedbackJs, /status\.innerHTML\s*=/, 'async status text is written into the announced node');
  assert.match(feedbackJs, /loadFeedbackStatus\(\);/, 'status refreshes after a successful async submit');
});
