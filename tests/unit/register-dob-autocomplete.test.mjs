// WCAG 1.3.5 (Identify Input Purpose) regression: the registration age-gate
// "Date of Birth" field is an identity field whose purpose must be exposed as
// autocomplete="bday" so password managers / assistive tech can identify and
// fill it. Assertions are scalar/boolean source checks -- no DOM diffing.
// They must fail on the unfixed source and pass once the token is added.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/register.html', import.meta.url),
    'utf8',
);

/** The "Date of Birth" input inside the registration age-gate. */
function dobInput() {
    const group = SRC.match(/<div class="form-group hidden" id="dob-gate-container">[\s\S]*?<\/div>/);
    if (!group) return '';
    const input = group[0].match(/<input[^>]*id="dob"[^>]*\/?>/);
    return input ? input[0] : '';
}

test('the registration age gate has a dedicated date-of-birth field', () => {
    const input = dobInput();
    assert.ok(input, 'expected the #dob input in #dob-gate-container');
    assert.match(input, /type="date"/, 'it must remain a date input');
    assert.match(
        SRC,
        /<label for="dob">Date of Birth<\/label>/,
        'the field is labelled as the user date of birth',
    );
});

test('the registration date-of-birth field exposes its input purpose', () => {
    const input = dobInput();
    assert.ok(input, 'expected the #dob input');
    assert.match(
        input,
        /autocomplete="bday"/,
        'WCAG 1.3.5 / autofill needs autocomplete="bday" for a birthday',
    );
    assert.doesNotMatch(
        input,
        /autocomplete="(off|birthday|current-password|new-password)"/,
        'it must not carry a wrong input-purpose token',
    );
});
