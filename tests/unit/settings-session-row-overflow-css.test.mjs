/**
 * Visual guard for the settings Active Sessions / Known Devices rows.
 * Scalar CSS/markup assertions only -- no happy-dom construction or deep diff.
 *
 * `.session-info` is the shrinkable middle of the `.session-item` flex row,
 * but the default `min-width: auto` pins it to its min-content width. A long
 * unbroken, user-controlled device name therefore pushed the Revoke / Rename
 * / Forget buttons out of the settings card and clipped the value on narrow
 * viewports. Let the column shrink and give the name and its metadata lines
 * an ellipsis / wrap opportunity so the row reflows inside the card.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/components/cards.css', import.meta.url);
const HTML_URL = new URL('../../src/settings.html', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(css);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in cards.css`);
  return m[1];
}

test('session rows are flex rows with a shrinkable details column', () => {
  const css = readFileSync(CSS_URL, 'utf8');
  assert.match(ruleBody(css, '.session-item'), /display:\s*flex\s*;/);
  assert.match(ruleBody(css, '.session-item'), /justify-content:\s*space-between\s*;/);
  const info = ruleBody(css, '.session-info');
  assert.match(info, /flex:\s*1\s*;/);
  assert.match(info, /min-width:\s*0\s*;/, 'details column must shrink below its min-content width');
});

test('long device names ellipsize instead of overflowing the card', () => {
  const device = ruleBody(readFileSync(CSS_URL, 'utf8'), '.session-device');
  assert.match(device, /overflow:\s*hidden\s*;/);
  assert.match(device, /text-overflow:\s*ellipsis\s*;/);
  assert.match(device, /white-space:\s*nowrap\s*;/);
});

test('session metadata wraps on narrow cards', () => {
  const details = ruleBody(readFileSync(CSS_URL, 'utf8'), '.session-details');
  assert.match(details, /display:\s*flex\s*;/);
  assert.match(details, /flex-wrap:\s*wrap\s*;/);
});

test('sessions and devices lists use these rows in the settings markup', () => {
  const html = readFileSync(HTML_URL, 'utf8');
  const sec = html.indexOf('<section id="sessions-section"');
  assert.notEqual(sec, -1, 'sessions settings section missing');
  const markup = html.slice(sec, html.indexOf('</section>', sec));
  assert.match(markup, /id="sessions-list"\s+class="sessions-list"/);
  assert.match(markup, /id="devices-list"\s+class="sessions-list"/);
});
