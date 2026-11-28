// A11y regression (WCAG 1.3.1 / 4.1.2): the visually hidden avatar file
// picker in src/settings.html had no programmatic accessible name -- no
// <label for>, no wrapping <label>, no aria-label and no aria-labelledby.
// It now declares an aria-label so assistive tech can announce the picker.
// Scalar/attribute source assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

function avatarInputTag() {
    const match = SETTINGS.match(/<input\b[^>]*\bid="avatar-input"[^>]*>/i);
    assert.ok(match, 'expected #avatar-input in src/settings.html');
    return match[0];
}

test('the avatar file picker declares a non-empty programmatic name', () => {
    const tag = avatarInputTag();
    assert.match(tag, /\btype="file"/i, 'the field must remain a file picker');
    assert.match(tag, /\baria-label="[^"]*\S[^"]*"/i,
        'the hidden picker must carry a non-empty aria-label');
});

test('the avatar file picker keeps its hidden presentation and accept filter', () => {
    const tag = avatarInputTag();
    assert.match(tag, /\baccept="image\/\*"/i, 'the image filter is unchanged');
    assert.match(tag, /\bhidden\b/i, 'the picker remains visually hidden');
});
