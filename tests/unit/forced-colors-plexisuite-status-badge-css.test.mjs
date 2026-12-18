/**
 * Suite status pill in Windows High Contrast (`forced-colors: active`).
 *
 * The shared `.plexisuite-status-badge` pill (launcher domain items,
 * workspace header, PlexiSum indexed/calculated/building chips) paints its
 * tone only with an author wash + ink, with no border on the base pill.
 * forced-colors collapses each wash/ink to the system Canvas / CanvasText
 * pair: the pill boundary disappears against its card and every tone reads
 * with the same ink. launcher.css now remaps each tone to the distinct
 * system inks the sibling status pills use (`.profile-status`,
 * `.Join-status`: success/indexed/calculated -> Highlight,
 * warning/building -> LinkText, danger -> ButtonText, muted -> GrayText)
 * and gives the pill a CanvasText edge. Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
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

/** Declaration bodies of every rule (grouped selectors split) naming `selector`. */
function bodiesFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const bodies = [];
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (selectors.includes(selector.trim())) bodies.push(m[2]);
    }
    return bodies;
}

const STATES = [
    ['success', 'var(--success)', 'Highlight'],
    ['warning', 'var(--warning)', 'LinkText'],
    ['danger', 'var(--danger-hover)', 'ButtonText'],
    ['muted', 'var(--text-muted)', 'GrayText'],
    ['indexed', 'var(--success)', 'Highlight'],
    ['calculated', 'var(--success)', 'Highlight'],
    ['building', 'var(--warning)', 'LinkText'],
];

test('normal theme defines every status-badge tone with author inks and no pill border', () => {
    const base = ruleBodyFor(css, '.plexisuite-status-badge');
    assert.ok(base.includes('border-radius: 999px'), 'base pill is a pill');
    assert.doesNotMatch(
        base,
        /border\s*:/,
        'base pill has no border in normal theming, so its boundary relies on the wash',
    );
    for (const [state, ink] of STATES) {
        const bodies = bodiesFor(css, `.plexisuite-status-badge.is-${state}`);
        assert.ok(bodies.length > 0, `${state} has a normal rule`);
        const body = bodies[0];
        assert.ok(body.includes('color:'), `${state} sets an ink`);
        assert.ok(body.includes(ink), `${state} uses author ink ${ink}`);
        assert.ok(body.includes('background:'), `${state} uses an author wash`);
    }
});

test('forced-colors remaps each status-badge tone to a distinct system ink', () => {
    const block = forcedBlockFor(css, '.plexisuite-status-badge.is-success');
    const inks = new Set();
    for (const [state, , ink] of STATES) {
        const match = block.match(
            new RegExp(`\\.plexisuite-status-badge\\.is-${state}\\s*\\{\\s*color:\\s*([A-Za-z]+)\\s*;`),
        );
        assert.notEqual(match, null, `${state} has a forced-colors colour`);
        assert.equal(match[1], ink, `${state} uses the sibling-pill system ink`);
        inks.add(match[1]);
    }
    assert.equal(inks.size, 4, 'tones collapse to four distinct system inks, not one');
    assert.doesNotMatch(block, /var\(--/,
        'no author colour token survives inside the status-badge remap');
});

test('forced-colors gives the status-badge pill a visible boundary', () => {
    const block = forcedBlockFor(css, '.plexisuite-status-badge.is-success');
    assert.match(
        block,
        /\.plexisuite-status-badge\s*\{\s*border:\s*1px solid CanvasText\s*;/,
        'pill gets a system edge so its boundary survives the Canvas wash',
    );
});

test('the forced-colors remap follows the normal status-badge rules so it wins the cascade', () => {
    const normalBuilding = css.indexOf('.plexisuite-status-badge.is-building {');
    const forcedSuccess = css.indexOf('.plexisuite-status-badge.is-success { color: Highlight; }');
    assert.notEqual(normalBuilding, -1, 'normal building rule exists');
    assert.notEqual(forcedSuccess, -1, 'forced success rule exists');
    assert.equal(forcedSuccess > normalBuilding, true,
        'equal-specificity forced rules must come after the normal rules');
});
