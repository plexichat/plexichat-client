/**
 * `.member-status.idle` / `.dnd` aliases in Windows High Contrast
 * (`forced-colors: active`).
 *
 * badges.css defines a second avatar variant of the `.member-status` dot
 * whose warning/error states are spelled `idle` / `dnd`
 * (`.member-status.idle, .member-status.away { background: var(--warning) }`,
 * `.member-status.busy, .member-status.dnd { background: var(--error) }`).
 * The forced-colors remap in members.css only listed the `away` / `busy`
 * spellings used by its own 8px variant, so an `idle` or `dnd` dot fell
 * through to the generic `.member-status { background: Canvas }` fill:
 * both states rendered as the same hollow ring and read identically,
 * unlike online/offline. members.css now remaps the `idle` / `dnd`
 * aliases alongside `away` / `busy`. Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const membersCss = readFileSync(
    new URL('../../src/css/features/members.css', import.meta.url),
    'utf8',
);
const badgesCss = readFileSync(
    new URL('../../src/css/components/badges.css', import.meta.url),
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

test('badges.css defines the idle/dnd aliases for the member-status dot', () => {
    assert.match(badgesCss, /\.member-status\.idle, \.member-status\.away \{ background: var\(--warning\); \}/,
        'idle is a defined state of this dot, aliasing away');
    assert.match(badgesCss, /\.member-status\.busy, \.member-status\.dnd \{ background: var\(--error\); \}/,
        'dnd is a defined state of this dot, aliasing busy');
});

test('forced-colors remaps idle to LinkText and dnd to ButtonText, distinct from each other', () => {
    const idleBlock = forcedBlockFor(membersCss, '.member-status.idle');
    assert.match(idleBlock, /\.member-status\.idle,[^}]*background:\s*LinkText\s*;/,
        'idle shares the away system colour instead of falling through to Canvas');

    const dndBlock = forcedBlockFor(membersCss, '.member-status.dnd');
    assert.match(dndBlock, /\.member-status\.dnd,[^}]*background:\s*ButtonText\s*;/,
        'dnd shares the busy system colour instead of falling through to Canvas');

    assert.doesNotMatch(forcedBlockFor(membersCss, '.member-status {'), /var\(--/,
        'no author colour token survives inside the forced-colors remap');
});

test('base member-status states in members.css are unchanged', () => {
    assert.match(ruleBodyFor(membersCss, '.member-status.away'), /background:\s*var\(--warning\)\s*;/);
    assert.match(ruleBodyFor(membersCss, '.member-status.busy'), /background:\s*var\(--error\)\s*;/);
    assert.equal(membersCss.includes('.member-status.idle {'), false,
        'no new normal-theme rule: the aliases stay badges.css-owned');
});
