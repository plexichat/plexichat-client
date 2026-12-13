/**
 * Workspace app chip in Windows High Contrast (`forced-colors: active`).
 *
 * The `.plexisuite-workspace-app-chip` pill sits in the workspace heading
 * beside `.plexisuite-status-badge` (workspace-header.js appends both to
 * the title line / header). The status badge received a forced-colors
 * remap, but the app chip did not: it paints its identity only with an
 * author accent wash + ink, with no border on the base pill.
 * forced-colors collapses the wash and ink to the system Canvas /
 * CanvasText pair, so the chip boundary disappears against the heading
 * and the chip reads as plain title text. launcher.css now remaps the
 * accent ink to Highlight (the system ink the sibling status pills use
 * for their good/active tone) and gives the chip a CanvasText edge.
 * Normal themes are untouched.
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

const SELECTOR = '.plexisuite-workspace-app-chip';

test('normal theme defines the app chip as a borderless accent pill', () => {
    const base = ruleBodyFor(css, SELECTOR);
    assert.ok(base.includes('border-radius: 999px'), 'app chip is a pill');
    assert.ok(base.includes('padding: 2px 8px'), 'app chip has pill padding');
    assert.ok(base.includes('color: var(--accent-ink)'), 'app chip uses accent ink');
    assert.ok(
        base.includes('background: color-mix(in srgb, var(--accent) 12%, transparent)'),
        'app chip uses an author accent wash',
    );
    assert.doesNotMatch(
        base,
        /border\s*:/,
        'base pill has no border in normal theming, so its boundary relies on the wash',
    );
});

test('forced-colors remaps the app chip to Highlight with a CanvasText edge', () => {
    const block = forcedBlockFor(css, SELECTOR);
    assert.match(
        block,
        /\.plexisuite-workspace-app-chip\s*\{\s*border:\s*1px solid CanvasText\s*;\s*color:\s*Highlight\s*;/,
        'chip gets a system edge and the sibling active-tone ink',
    );
    assert.doesNotMatch(block, /var\(--/,
        'no author colour token survives inside the app-chip remap');
});

test('the forced-colors remap follows the normal app-chip rule so it wins the cascade', () => {
    const normalChip = css.indexOf(`${SELECTOR} {`);
    const forcedChip = css.indexOf('color: Highlight;', normalChip);
    assert.notEqual(normalChip, -1, 'normal app-chip rule exists');
    assert.notEqual(forcedChip, -1, 'forced app-chip colour exists');
    assert.equal(forcedChip > normalChip, true,
        'equal-specificity forced rule must come after the normal rule');
});
