/**
 * Visual guard for the Security > Two-Factor Authentication manual secret.
 * Scalar CSS/markup assertions only -- no happy-dom construction or deep diff.
 *
 * `.manual-entry code` holds the one-line base32 2FA secret. It was an
 * inline-block with no width cap and no soft-wrap opportunity, so on narrow
 * settings cards the unbroken token kept its full min-content width and was
 * clipped at the card/viewport edge. Cap it and give it a wrap opportunity;
 * `user-select: all` still copies the whole secret.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const HTML_URL = new URL('../../src/settings.html', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(css);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in settings.css`);
  return m[1];
}

test('the manual-entry secret is a real unbroken token in the 2FA card', () => {
  const html = readFileSync(HTML_URL, 'utf8');
  const sec = html.indexOf('<section id="security-section"');
  assert.notEqual(sec, -1, 'security settings section missing');
  const end = html.indexOf('</section>', sec);
  const markup = html.slice(sec, end);
  assert.match(markup, /class="manual-entry"/, 'the 2FA manual-entry paragraph must exist');
  const m = /<p class="manual-entry">([\s\S]*?)<\/p>/.exec(markup);
  assert.ok(m, 'the manual-entry paragraph must wrap the secret code');
  assert.match(m[1], /<code id="2fa-secret"><\/code>/, 'secret code must live inside manual-entry');
});

test('the secret chip keeps its inline-block, monospace, select-all styling', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.manual-entry code');
  assert.match(body, /display:\s*inline-block\s*;/, 'the chip must stay inline-block');
  assert.match(body, /user-select:\s*all\s*;/, 'select-all copy must be preserved');
  assert.match(body, /font-family:\s*var\(--font-mono\)/, 'the monospace secret must stay');
});

test('the unbroken secret is capped and allowed to wrap inside the card', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.manual-entry code');
  assert.match(body, /max-width:\s*100%\s*;/, 'cap the chip to the settings card width');
  assert.match(body, /overflow-wrap:\s*anywhere\s*;/, 'give the unbroken base32 token a wrap opportunity');
  assert.doesNotMatch(body, /(?:^|[^-])width:\s*\d+px/, 'no fixed pixel width that defeats the cap');
});
