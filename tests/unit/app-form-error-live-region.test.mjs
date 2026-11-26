// A11y regression (WCAG 4.1.3 Status Messages): the Settings -> Applications
// form writes failed async create/update results into a plain inline
// <div id="app-form-error" class="error-message"> with no live-region
// semantics and no toast in the error branch, so screen readers were never
// told the save failed. The node now carries role="alert" and
// aria-live="assertive". Scalar / attribute assertions on raw source bytes;
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (envName, rel) => readFileSync(
  process.env[envName] || new URL(rel, import.meta.url), 'utf8',
);
const settingsHtml = read('PLEXICHAT_SETTINGS_HTML', '../../src/settings.html');
const appsJs = read('PLEXICHAT_APPLICATIONS_JS', '../../src/js/settings/applications/index.js');

function openingTag(html, id) {
  const at = html.indexOf(`id="${id}"`);
  assert.notEqual(at, -1, `#${id} must exist in the markup`);
  const start = html.lastIndexOf('<', at);
  const end = html.indexOf('>', at);
  assert.ok(start >= 0 && end > at, `#${id} must sit inside an element tag`);
  return html.slice(start, end + 1);
}

test('app-form-error is an assertive live region', () => {
  const tag = openingTag(settingsHtml, 'app-form-error');
  assert.match(tag, /role="alert"|aria-live="assertive"/,
    '#app-form-error must be announced assertively on save failure');
  assert.doesNotMatch(tag, /aria-live="off"/, 'the live region must not be silenced');
});

test('app-form-error has exactly one role and one aria-live, no duplicate announcer', () => {
  const tag = openingTag(settingsHtml, 'app-form-error');
  assert.equal((tag.match(/\brole\s*=/gi) || []).length, 1, 'exactly one role attribute');
  assert.equal((tag.match(/\baria-live\s*=/gi) || []).length, 1, 'exactly one aria-live attribute');
});

test('the failed async save writes inline into the announced element', () => {
  assert.match(appsJs, /getElementById\(['"]app-form-error['"]\)/,
    'the applications module must resolve #app-form-error');
  assert.match(appsJs, /PlexiAPI\.(updateApplication|createApplication)\(/,
    'the inline node is the feedback for an async create/update round-trip');
  assert.match(appsJs, /error\.textContent\s*=\s*result\?\.error\?\.message\s*\|\|\s*['"]Failed to save application['"]/,
    'the async result.error branch must populate the announced inline node');
  assert.match(appsJs, /error\.textContent\s*=\s*['"]Failed to save application['"]/,
    'the caught-throw branch must populate the announced inline node');
});
