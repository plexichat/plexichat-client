/**
 * Visual guard for the Security > Passkeys rows.
 * Scalar CSS/markup assertions only -- no happy-dom construction or deep diff.
 *
 * Passkey rows are built with `.passkey-item`, `.passkey-info`,
 * `.passkey-details` and `.passkey-actions`, but none of those classes had a
 * rule: the key icon, device name, metadata and both action buttons stacked as
 * unstyled block content instead of one aligned row. Lay each passkey out as a
 * flex row with a shrinkable, ellipsizing details column and the actions pinned
 * right, so a long device name cannot widen the row past the settings card.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const JS_URL = new URL('../../src/js/settings/security/passkeys.js', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(css, selector) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in settings.css`);
  return m[1];
}

test('passkey rows are rendered with the layout hooks the CSS targets', () => {
  const js = readFileSync(JS_URL, 'utf8');
  for (const cls of ['passkey-item', 'passkey-info', 'passkey-details', 'passkey-name', 'passkey-meta', 'passkey-actions']) {
    assert.match(js, new RegExp(`class="${cls}"`), `passkey renderer must emit class="${cls}"`);
  }
});

test('each passkey is one aligned flex row with a shrinkable info column', () => {
  const css = readFileSync(CSS_URL, 'utf8');
  const item = ruleBody(css, '.passkey-item');
  assert.match(item, /display:\s*flex\s*;/, 'passkey row must be a flex row');
  assert.match(item, /align-items:\s*center\s*;/, 'icon / details / actions must be vertically centred');
  assert.match(item, /justify-content:\s*space-between\s*;/, 'actions stay pinned to the right edge');
  assert.match(item, /gap:/, 'the row needs a gap between info and actions');

  const info = ruleBody(css, '.passkey-info');
  assert.match(info, /display:\s*flex\s*;/, 'icon and details must share one row');
  assert.match(info, /flex:\s*1\b/, 'info column fills the space left by the actions');
  assert.match(info, /min-width:\s*0\s*;/, 'info column must be allowed to shrink');
});

test('long passkey device names ellipsize instead of clipping the card', () => {
  const css = readFileSync(CSS_URL, 'utf8');
  const details = ruleBody(css, '.passkey-details');
  assert.match(details, /display:\s*flex\s*;/, 'details column must be a flex box');
  assert.match(details, /flex-direction:\s*column\s*;/, 'name sits above metadata');
  assert.match(details, /min-width:\s*0\s*;/, 'details column must shrink below its min-content width');

  for (const selector of ['.passkey-name', '.passkey-meta']) {
    const body = ruleBody(css, selector);
    assert.match(body, /overflow:\s*hidden\s*;/, `${selector} must clip overflow`);
    assert.match(body, /text-overflow:\s*ellipsis\s*;/, `${selector} must ellipsize`);
    assert.match(body, /white-space:\s*nowrap\s*;/, `${selector} must stay one line`);
    assert.doesNotMatch(body, /(?:^|[^-])width:\s*\d+px/, `${selector} must not use a fixed pixel width`);
  }
});

test('passkey action buttons stay a fixed group on the row', () => {
  const css = readFileSync(CSS_URL, 'utf8');
  const actions = ruleBody(css, '.passkey-actions');
  assert.match(actions, /display:\s*flex\s*;/, 'rename and revoke stay in one row');
  assert.match(actions, /flex-shrink:\s*0\s*;/, 'actions must not be squeezed by a long device name');
});
