/**
 * `.profile-status` pill in Windows High Contrast (`forced-colors: active`).
 *
 * The profile modal's status pill (members.js openProfileModal,
 * friends/profile) paints presence only with an author `color` token:
 * online / idle / dnd in profile.css, offline in members.css, invisible at
 * the end of profile.css. Every sibling presence indicator (.presence-dot,
 * .profile-presence-dot, .member-status, .status-indicator) already remaps
 * its states to distinct system colours in forced-colors, but the pill did
 * not: forced-colors collapses each author ink to CanvasText, so with a
 * custom status text (formatStatusText shows the custom text instead of
 * the state word) every state read identically. profile.css now remaps
 * each state to the same distinct system inks the sibling dots use.
 * Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const profileCss = readFileSync(
    new URL('../../src/css/features/profile.css', import.meta.url),
    'utf8',
);
const membersCss = readFileSync(
    new URL('../../src/css/features/members.css', import.meta.url),
    'utf8',
);

function balancedFrom(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block');
}

/** Body of the first `@media (forced-colors: active)` block covering `selector`. */
function forcedBlockFor(source, selector) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    for (;;) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1, `no forced-colors block covers ${selector}`);
        const body = balancedFrom(source, source.indexOf('{', start));
        if (body.includes(selector)) return body;
        from = start + marker.length;
    }
}

function ruleBodyFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    return balancedFrom(source, source.indexOf('{', at));
}

test('normal theme defines all five profile-status states across two files', () => {
    assert.match(ruleBodyFor(profileCss, '.profile-status.online'), /color:\s*var\(--success\)\s*;/);
    assert.match(ruleBodyFor(profileCss, '.profile-status.idle'), /color:\s*var\(--warning\)\s*;/);
    assert.match(ruleBodyFor(profileCss, '.profile-status.dnd'), /color:\s*var\(--error\)\s*;/);
    assert.match(ruleBodyFor(profileCss, '.profile-status.invisible'), /color:\s*var\(--text-muted\)\s*;/);
    assert.match(ruleBodyFor(membersCss, '.profile-status.offline'), /color:\s*var\(--text-muted\)\s*;/,
        'offline is defined in members.css, the other half of the cascade');
});

test('forced-colors remaps each profile-status state to a distinct system ink', () => {
    const online = forcedBlockFor(profileCss, '.profile-status.online');
    assert.match(online, /\.profile-status\.online[^}]*color:\s*Highlight\s*;/, 'online');
    assert.match(online, /\.profile-status\.idle[^}]*color:\s*LinkText\s*;/, 'idle');
    assert.match(online, /\.profile-status\.dnd[^}]*color:\s*ButtonText\s*;/, 'dnd');
    assert.match(online, /\.profile-status\.offline,[^}]*\.profile-status\.invisible[^}]*color:\s*GrayText\s*;/,
        'offline and invisible share the one inactive cue, as sibling dots do');
    assert.doesNotMatch(online, /var\(--/,
        'no author colour token survives inside the forced-colors remap');
});

test('the forced-colors remap follows the normal invisible rule so it wins the cascade', () => {
    const normalInvisible = profileCss.indexOf('.profile-status.invisible {');
    const forcedOnline = profileCss.indexOf('.profile-status.online { color: Highlight; }');
    assert.notEqual(normalInvisible, -1, 'normal invisible rule exists');
    assert.notEqual(forcedOnline, -1, 'forced online rule exists');
    assert.equal(forcedOnline > normalInvisible, true,
        'equal-specificity forced rules must come after the normal invisible rule');
});
