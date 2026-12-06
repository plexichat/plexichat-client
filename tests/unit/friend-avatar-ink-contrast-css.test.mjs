/**
 * Friend-avatar ink regression.
 *
 * The friends lists (friends.js / requests.js / self.js / blocked.js) emit
 * `.friend-avatar` with an inline palette background; the component falls
 * back to `var(--accent)`. It carried a bare `color: white` for fallback
 * text/icons, which lands near 1.9:1 on the accent fill — below WCAG AA.
 * Keep the label-on-accent token ink, the same one `.avatar-initials` uses.
 *
 * Scalar/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const avatarsCss = readFileSync(
    new URL('../../src/css/components/avatars.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const friendsJs = readFileSync(
    new URL('../../src/js/friends/lists/friends.js', import.meta.url), 'utf8');

/** Declaration block following an exact selector (comments stripped). */
function ruleBlock(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    const close = plain.indexOf('}', open);
    assert.ok(close > open, `unbalanced CSS rule: ${selector}`);
    return plain.slice(open + 1, close);
}

test('friends list emits the friend-avatar class', () => {
    assert.match(friendsJs, /class="friend-avatar"/);
});

test('friend-avatar rule exists and uses label-on-accent ink', () => {
    const block = ruleBlock(avatarsCss, '.friend-avatar');
    assert.match(block, /color:\s*var\(--color-primary-contrast\)\s*;/);
    assert.doesNotMatch(block, /color:\s*white\s*;/);
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgb\(/);
});

test('friend-avatar ink matches the avatar-initials ink', () => {
    assert.match(ruleBlock(avatarsCss, '.avatar-initials'),
        /color:\s*var\(--color-primary-contrast\)\s*;/);
    assert.match(ruleBlock(avatarsCss, '.friend-avatar'),
        /color:\s*var\(--color-primary-contrast\)\s*;/);
});

test('referenced token exists in the design system', () => {
    assert.match(variablesCss, /--color-primary-contrast\s*:/);
});
