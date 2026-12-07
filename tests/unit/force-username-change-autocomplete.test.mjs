// WCAG 1.3.5 (Identify Input Purpose) regression: the "Force Username Change"
// account modal renders a "New Username" text input dynamically. It had no
// autocomplete token, so password managers / assistive tech could not identify
// the field's purpose and would not offer to fill it.
//
// Assertions are scalar/boolean source checks -- no DOM construction/diffing.
// They must fail on the unfixed source and pass once the token is added.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/ui/modal.js', import.meta.url),
    'utf8',
);

/** The dynamically-rendered "New Username" input in the force-change modal. */
function newUsernameInput() {
    const input = SRC.match(/<input[^>]*id="new-forced-username"[^>]*\/?>/);
    return input ? input[0] : '';
}

test('the force-username-change modal has a dedicated username field', () => {
    const input = newUsernameInput();
    assert.ok(input, 'expected the #new-forced-username input in showForceUsernameChangeModal');
    assert.match(input, /type="text"/, 'it must remain a text input');
    assert.match(
        SRC,
        /<label for="new-forced-username">New Username<\/label>/,
        'the field is labelled as a username (WCAG 1.3.5 username purpose)',
    );
});

test('the force-username-change username field exposes its input purpose', () => {
    const input = newUsernameInput();
    assert.ok(input, 'expected the #new-forced-username input');
    assert.match(
        input,
        /autocomplete="username"/,
        'WCAG 1.3.5 / password managers need autocomplete="username" here',
    );
});
