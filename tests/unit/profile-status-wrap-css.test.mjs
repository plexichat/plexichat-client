/**
 * Reflow guard for the profile card's custom status line.
 *
 * `.profile-status` (#profile-status, friends/profile/index.js) is an
 * inline-block pill that paints the user-supplied custom status verbatim
 * (formatStatusText returns it unchanged, up to the 128-char field cap).
 * The modal card clips horizontally (`.modal-profile .modal-content` uses
 * `overflow: hidden auto` to keep the banner inside the rounded corners),
 * and the pill had no max-width or wrap opportunity: one long unbroken
 * status (a URL or code string) made the box wider than the card and the
 * text was cut mid-word at both edges with no ellipsis and no way to read
 * the tail. Cap the pill at its container and let long tokens break.
 *
 * Scalar/attribute assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const PROFILE_CSS = fileURLToPath(new URL('../../src/css/features/profile.css', import.meta.url));
const PROFILE_JS = fileURLToPath(new URL('../../src/js/friends/profile/index.js', import.meta.url));
const css = fs.readFileSync(PROFILE_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('profile modal still clips horizontally so the banner stays inside the card', () => {
    const card = blockFor('.modal-profile .modal-content');
    assert.match(card, /overflow:\s*hidden auto\b/, 'card keeps the horizontal clip and vertical scroll');
});

test('custom status pill cannot outgrow the profile card', () => {
    const status = blockFor('.profile-status');
    assert.match(status, /display:\s*inline-block\b/, 'pill keeps its inline-block geometry');
    assert.match(status, /max-width:\s*100%\s*;/, 'pill is capped at the profile content width');
    assert.match(status, /overflow-wrap:\s*anywhere\s*;/, 'long unbroken status tokens get a wrap opportunity');
});

test('live profile renderer paints the raw custom status into #profile-status', () => {
    const js = fs.readFileSync(PROFILE_JS, 'utf8');
    assert.ok(js.includes('profile-status'), '#profile-status is the status sink');
    assert.match(js, /formatStatusText\(\s*status,\s*presence\?\.custom_status\b/,
        'custom status is formatted verbatim');
    assert.ok(js.includes('statusEl.textContent = statusText'), 'status text is assigned as text');
});
