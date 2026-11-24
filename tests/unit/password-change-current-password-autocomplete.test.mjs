// WCAG 1.3.5 (Identify Input Purpose) regression: the Account Settings
// "Change Password" flow reuses the edit modal. Its "Current Password" field
// (shown only for the `password` edit flow) had no autocomplete token, so
// password managers could not recognise it as the account's existing password
// and would not offer to fill it.
//
// Assertions are scalar/boolean source checks -- no DOM construction/diffing.
// They must fail on the unfixed source and pass once the token is added.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/settings.html', import.meta.url),
    'utf8',
);

/** The "Current Password" input inside the edit modal's password-confirm group. */
function currentPasswordInput() {
    const group = SRC.match(/<div class="form-group hidden" id="password-confirm-group">[\s\S]*?<\/div>/);
    if (!group) return '';
    const input = group[0].match(/<input[^>]*id="current-password"[^>]*\/?>/);
    return input ? input[0] : '';
}

test('the change-password modal has a dedicated current-password field', () => {
    const input = currentPasswordInput();
    assert.ok(input, 'expected the #current-password input in #password-confirm-group');
    assert.match(input, /type="password"/, 'it must remain a password input');
    assert.match(
        SRC,
        /<label for="current-password">Current Password<\/label>/,
        'the field is labelled as the account password (change-password flow)',
    );
});

test('the change-password current-password field exposes its input purpose', () => {
    const input = currentPasswordInput();
    assert.ok(input, 'expected the #current-password input in #password-confirm-group');
    assert.match(
        input,
        /autocomplete="current-password"/,
        'WCAG 1.3.5 / password managers need autocomplete="current-password" here',
    );
    assert.doesNotMatch(
        input,
        /autocomplete="new-password"/,
        'this is the existing password, never a newly generated one',
    );
});
