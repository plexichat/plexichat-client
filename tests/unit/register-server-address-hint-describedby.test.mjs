// WCAG 1.3.1 / 3.3.2 / 4.1.2 regression: the registration "Server Address"
// field renders a visible hint ("API server URL") but the hint had no id and
// the input had no aria-describedby link, so assistive tech never announced
// that the field expects an API server URL when focus landed on it. Scalar
// source/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/register.html', import.meta.url), 'utf8');

/** The #server-address input inside the registration form. */
function serverAddressInput() {
    const m = SRC.match(/<input\b[^>]*\bid="server-address"[^>]*>/);
    return m ? m[0] : '';
}

test('registration Server Address input is present', () => {
    assert.ok(serverAddressInput(),
        'expected the #server-address input in src/register.html');
});

test('Server Address input links its visible hint via aria-describedby', () => {
    const input = serverAddressInput();
    const m = input.match(/\baria-describedby="([^"]*)"/);
    const ids = m ? m[1].split(/\s+/).filter(Boolean) : [];
    assert.ok(ids.includes('server-address-hint'),
        '#server-address must reference its visible hint via aria-describedby');
});

test('the referenced hint id exists exactly once and carries the visible copy', () => {
    assert.equal((SRC.match(/\bid="server-address-hint"/g) || []).length, 1,
        'the referenced hint id must exist exactly once (no dangling link)');
    assert.match(SRC,
        /<small\s+class="hint"\s+id="server-address-hint"\s*>\s*API server URL\s*<\/small\s*>/,
        'the linked hint must still render the visible "API server URL" text');
});

test('the fix leaves the field type, name and placeholder intact', () => {
    const input = serverAddressInput();
    assert.match(input, /type="text"/, 'field must remain a text input');
    assert.match(input, /name="server_address"/, 'field name must be unchanged');
    assert.match(input, /placeholder="https:\/\/api\.plexichat\.com"/,
        'placeholder must be unchanged');
});
