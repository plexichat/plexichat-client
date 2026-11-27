// WCAG 1.3.1 / 1.3.5 regression: the registration age-gate "Date of Birth"
// field renders a visible hint ("You must be at least 13 years old.") with a
// stable id (#dob-hint), but the input never referenced it via
// aria-describedby. Assistive tech therefore never announced the minimum-age
// requirement when focus landed on the field. Scalar/source assertions only --
// no happy-dom DOM deep-diff.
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

test('the date-of-birth field links its visible hint via aria-describedby', () => {
    const input = dobInput();
    assert.ok(input, 'expected the #dob input in #dob-gate-container');
    assert.match(
        input,
        /\baria-describedby="dob-hint"/,
        '#dob must reference the visible #dob-hint via aria-describedby',
    );
    assert.equal(
        (SRC.match(/id="dob-hint"/g) || []).length,
        1,
        'the referenced hint id must exist exactly once (no dangling link)',
    );
});

test('the linked hint carries the visible minimum-age description', () => {
    assert.match(
        SRC,
        /<span class="hint" id="dob-hint"[\s\S]*?>You must be at least 13 years old\.<\/span\s*>/,
        'the referenced hint must render the minimum-age text',
    );
});
