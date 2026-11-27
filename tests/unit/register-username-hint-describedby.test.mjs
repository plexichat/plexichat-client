// WCAG 1.3.1 / 4.1.2 regression: the registration "Username" field renders a
// visible hint ("3-32 characters") but neither the hint nor the input linked
// it via aria-describedby, so assistive tech never announced the length
// constraint when focus landed on the field. Scalar/source assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/register.html', import.meta.url), 'utf8');

/** The username input inside the registration form. */
function usernameInput() {
    const m = SRC.match(/<input\b[^>]*\bid="username"[^>]*>/);
    return m ? m[0] : '';
}

test('the username field keeps its native required attribute', () => {
    const input = usernameInput();
    assert.ok(input, 'expected the #username input in register.html');
    assert.match(input, /\brequired(?=\s|\/|>)/, 'field must remain natively required');
});

test('the username field links its visible hint via aria-describedby', () => {
    const input = usernameInput();
    assert.match(
        input,
        /\baria-describedby="username-hint"/,
        '#username must reference the visible #username-hint via aria-describedby',
    );
    assert.equal(
        (SRC.match(/id="username-hint"/g) || []).length,
        1,
        'the referenced hint id must exist exactly once (no dangling link)',
    );
});

test('the linked hint carries the visible length description', () => {
    assert.match(
        SRC,
        /<span class="hint" id="username-hint">3-32 characters<\/span\s*>/,
        'the referenced hint must render the 3-32 characters text',
    );
});
