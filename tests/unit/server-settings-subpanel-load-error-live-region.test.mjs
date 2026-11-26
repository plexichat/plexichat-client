// A11y regression (WCAG 4.1.3 Status Messages): the server-settings sub-panels
// wrote failed async load results into plain inline <div class="error"> nodes
// with no role=alert and no aria-live, so screen readers were never told the
// async fetch failed. The inline errors now carry assertive live-region
// semantics. Scalar / attribute assertions on raw source bytes; no happy-dom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  process.env.PLEXICHAT_SERVER_SETTINGS_DATA_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url),
  'utf8',
);

const PANELS = [
  ['webhooks', 'Failed to load webhooks', 'getServerWebhooks'],
  ['bans', 'Failed to load bans', 'getBans'],
  ['audit log', 'Failed to load audit log', 'getAuditLog'],
];

function errorLine(text) {
  const line = src.split('\n').find((l) => l.includes(text));
  assert.ok(line, `the inline "${text}" feedback node must exist`);
  return line;
}

for (const [label, text, api] of PANELS) {
  test(`failed ${label} load is announced as an assertive alert`, () => {
    const line = errorLine(text);
    assert.match(line, /role="alert"/, `${label}: error node must be an alert region`);
    assert.match(line, /aria-live="assertive"/, `${label}: error node must be announced assertively`);
    assert.doesNotMatch(line, /aria-live="off"/, `${label}: live region must not be silenced`);
  });

  test(`the ${label} error node has exactly one role and one aria-live`, () => {
    const line = errorLine(text);
    assert.equal((line.match(/\brole\s*=/gi) || []).length, 1, `${label}: exactly one role`);
    assert.equal((line.match(/\baria-live\s*=/gi) || []).length, 1, `${label}: exactly one aria-live`);
  });

  test(`the announced ${label} node is the async fetch error branch`, () => {
    assert.match(src, new RegExp(`await PlexiAPI\\.${api}\\(`), `${label}: load is an async round-trip`);
    assert.match(src, new RegExp(`if \\(result\\.error\\) \\{[\\s\\S]*?${text.replace(/ /g, '\\ ')}`),
      `${label}: async error branch writes the announced inline node`);
  });
}
