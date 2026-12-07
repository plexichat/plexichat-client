// WCAG 1.3.1 / 3.3.2 / 4.1.2 regression: the Add Friend dialog's
// "User ID or Username" control (#friend-identifier) is natively `required`
// and has a visible format hint ("Enter a 64-bit Snowflake ID or a unique
// username."), but the hint had no id and the input neither exposed its
// requiredness via aria-required nor referenced the hint via
// aria-describedby. Screen-reader users focusing the field therefore never
// heard the format guidance or the required state. Scalar source/attribute
// assertions only -- no happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const APP_HTML = readFileSync(
    new URL('../../src/app.html', import.meta.url), 'utf8');

/** The #friend-identifier input rendered in the Add Friend modal. */
function friendIdentifierInput(src) {
    const m = src.match(/<input\b[^>]*\bid\s*=\s*"friend-identifier"[^>]*>/i);
    return m ? m[0] : '';
}

test('Add Friend identifier field keeps its native required attribute', () => {
    const input = friendIdentifierInput(APP_HTML);
    assert.ok(input, 'expected the #friend-identifier input in src/app.html');
    assert.match(input, /\brequired(?=\s|>)/i,
        'the field must remain natively required');
});

test('Add Friend identifier field exposes requiredness to assistive tech', () => {
    const input = friendIdentifierInput(APP_HTML);
    assert.match(input, /\baria-required\s*=\s*"true"/i,
        'a natively required field must also carry aria-required="true"');
});

test('Add Friend identifier field links its visible format hint', () => {
    const input = friendIdentifierInput(APP_HTML);
    const m = input.match(/\baria-describedby\s*=\s*"([^"]*)"/i);
    const ids = m ? m[1].split(/\s+/).filter(Boolean) : [];
    assert.ok(ids.includes('friend-identifier-hint'),
        '#friend-identifier must reference its visible hint via aria-describedby');
});

test('the referenced hint id exists exactly once and carries the guidance', () => {
    assert.equal((APP_HTML.match(/\bid\s*=\s*"friend-identifier-hint"/gi) || []).length, 1,
        'the referenced hint id must exist exactly once (no dangling link)');
    assert.match(APP_HTML,
        /<p\s+id\s*=\s*"friend-identifier-hint"\s+class\s*=\s*"form-help"[^>]*>\s*Enter a 64-bit Snowflake ID or a unique username\./i,
        'the hint must still carry the visible Snowflake/username guidance');
});
