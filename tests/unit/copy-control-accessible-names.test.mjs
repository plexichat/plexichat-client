/**
 * Scalar regression: user-facing copy controls must name WHAT they copy, not
 * just say "Copy". Source-text attribute/literal checks only — no DOM deep-diff
 * (see scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function source(rel) {
  return fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
}

/** The opening tag of the button carrying the given id. */
function buttonTag(html, id) {
  const m = html.match(new RegExp('<button\\b[^>]*\\bid="' + id + '"[^>]*>', 'i'));
  return m ? m[0] : '';
}

function ariaLabel(tag) {
  const m = tag.match(/\baria-label="([^"]*)"/);
  return m ? m[1] : '';
}

function namesPayload(tag, words) {
  const label = ariaLabel(tag).toLowerCase();
  return label.includes('copy') && words.every((w) => label.includes(w));
}

const appHtml = source('src/app.html');
const settingsHtml = source('src/settings.html');
const membersJs = source('src/js/members.js');
const serverSettingsJs = source('src/js/modules/servers/parts/server-settings-data.js');

test('the Invite modal copy button is named "Copy invite link"', () => {
  const tag = buttonTag(appHtml, 'copy-invite-btn');
  assert.ok(tag, 'expected #copy-invite-btn in src/app.html');
  assert.ok(namesPayload(tag, ['invite', 'link']),
      '#copy-invite-btn needs an aria-label such as "Copy invite link"');
  assert.ok(/<label\b[^>]*\bfor="invite-link"/.test(appHtml), 'Invite Link label must remain associated');
  assert.ok(/<input\b[^>]*\bid="invite-link"[^>]*\breadonly\b/.test(appHtml),
      'the invite link must remain a visible readonly text input');
});

test('the settings user-ID copy button is named "Copy user ID"', () => {
  const tag = buttonTag(settingsHtml, 'copy-user-id-btn');
  assert.ok(tag, 'expected #copy-user-id-btn in src/settings.html');
  assert.ok(namesPayload(tag, ['user', 'id']),
      '#copy-user-id-btn needs an aria-label such as "Copy user ID"');
});

test('the settings bot-token copy button is named "Copy bot token"', () => {
  const tag = buttonTag(settingsHtml, 'copy-token-btn');
  assert.ok(tag, 'expected #copy-token-btn in src/settings.html');
  assert.ok(namesPayload(tag, ['bot', 'token']),
      '#copy-token-btn needs an aria-label such as "Copy bot token"');
});

test('the profile modal copy control names the user ID', () => {
  assert.ok(membersJs.includes('id="profile-copy-id-btn">Copy user ID</button>'),
      'profile copy control must read "Copy user ID", not a bare "Copy ID"');
  assert.ok(!membersJs.includes('id="profile-copy-id-btn">Copy ID</button>'),
      'the ambiguous "Copy ID" label must be gone');
});

test('copy-control names remain distinct within the settings view', () => {
  const labels = [...settingsHtml.matchAll(/<button\b[^>]*\bid="(copy-[^"]+)"[^>]*>/gi)]
      .map((m) => ariaLabel(m[0]))
      .filter(Boolean);
  assert.ok(labels.length >= 2, 'expected at least two named copy controls in settings.html');
  assert.equal(new Set(labels).size, labels.length, 'named copy controls must not collide');
});

test('icon-only emoji copy button keeps its accessible name', () => {
  assert.ok(serverSettingsJs.includes('class="icon-btn copy-emoji-btn"') &&
      serverSettingsJs.includes('aria-label="Copy emoji code"'),
      'the icon-only emoji copy button must stay named');
});
