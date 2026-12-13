/**
 * Status-picker dots in Windows High Contrast (`forced-colors: active`).
 *
 * The user-panel status menu (app/user-panel.js showStatusMenu) paints every
 * row's presence dot with the same `circle-fill` glyph and distinguishes
 * online / idle / dnd / invisible only by an author `color` token
 * (context-menu.css `.context-menu-item i.ph.status-icon.*`). Every sibling
 * presence indicator (.presence-dot, .profile-presence-dot, .member-status,
 * .status-indicator, .profile-status) already remaps its states to distinct
 * system colours in forced-colors, but these dots did not: forced-colors
 * collapses each author ink to CanvasText, so all four dots read identically
 * and no longer preview the presence cue used everywhere else. context-menu.css
 * now remaps each state to the same distinct system inks the sibling dots use.
 * Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/context-menu.css', import.meta.url),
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

const STATES = [
    ['online', '--success', 'Highlight'],
    ['idle', '--warning', 'LinkText'],
    ['dnd', '--error', 'ButtonText'],
    ['invisible', '--text-muted', 'GrayText'],
];

test('normal theme defines all four status-icon states with author tokens', () => {
    for (const [state, token] of STATES) {
        assert.match(
            ruleBodyFor(css, `.context-menu-item i.ph.status-icon.${state}`),
            new RegExp(`color:\\s*var\\(${token.replaceAll('-', '\\-')}\\)\\s*;`),
            state,
        );
    }
});

test('forced-colors remaps each status-icon state to a distinct system ink', () => {
    const block = forcedBlockFor(css, '.context-menu-item i.ph.status-icon.online');
    const inks = new Set();
    for (const [state, , ink] of STATES) {
        const match = block.match(
            new RegExp(`\\.status-icon\\.${state}\\s*\\{\\s*color:\\s*([A-Za-z]+)\\s*;`),
        );
        assert.notEqual(match, null, `${state} has a forced-colors colour`);
        assert.equal(match[1], ink, `${state} uses the sibling-dot system ink`);
        inks.add(match[1]);
    }
    assert.equal(inks.size, STATES.length, 'every state reads distinctly in forced-colors');
    assert.doesNotMatch(block, /\.status-icon\.[a-z]+\s*\{[^}]*var\(--/,
        'no author colour token survives inside the status-icon remap');
});

test('the forced-colors remap follows the normal status-icon rules so it wins the cascade', () => {
    const normalInvisible = css.indexOf('.context-menu-item i.ph.status-icon.invisible {');
    const forcedOnline = css.indexOf(
        '.context-menu-item i.ph.status-icon.online { color: Highlight; }',
    );
    assert.notEqual(normalInvisible, -1, 'normal invisible rule exists');
    assert.notEqual(forcedOnline, -1, 'forced online rule exists');
    assert.equal(forcedOnline > normalInvisible, true,
        'equal-specificity forced rules must come after the normal rules');
});
