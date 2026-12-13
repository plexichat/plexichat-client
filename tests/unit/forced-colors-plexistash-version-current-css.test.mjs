/**
 * PlexiStash "Current" version pill in Windows High Contrast
 * (`forced-colors: active`).
 *
 * The `.plexistash-version-current` pill (versions.js appends it to the
 * version meta line for the current version) is the borderless accent
 * pill remaining after the workspace-app-chip and status-badge remaps:
 * it paints its identity only with an author accent wash + ink, with no
 * border on the base pill. forced-colors collapses the wash and ink to
 * the system Canvas / CanvasText pair, so the pill boundary disappears
 * against the meta line and the current-version marker reads as plain
 * meta text. plexistash.css now remaps the accent ink to Highlight (the
 * system ink the sibling workspace app chip uses) and gives the pill a
 * CanvasText edge. Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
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

const SELECTOR = '.plexistash-version-current';

test('normal theme defines the version pill as a borderless accent pill', () => {
    const base = ruleBodyFor(css, SELECTOR);
    assert.ok(base.includes('border-radius: 999px'), 'version pill is a pill');
    assert.ok(base.includes('padding: 1px 6px'), 'version pill has pill padding');
    assert.ok(base.includes('color: var(--accent-ink)'), 'version pill uses accent ink');
    assert.ok(
        base.includes('background: var(--accent-soft)'),
        'version pill uses an author accent wash',
    );
    assert.doesNotMatch(
        base,
        /border\s*:/,
        'base pill has no border in normal theming, so its boundary relies on the wash',
    );
});

test('forced-colors remaps the version pill to Highlight with a CanvasText edge', () => {
    const block = forcedBlockFor(css, SELECTOR);
    assert.match(
        block,
        /\.plexistash-version-current\s*\{\s*border:\s*1px solid CanvasText\s*;\s*color:\s*Highlight\s*;/,
        'pill gets a system edge and the sibling app-chip ink',
    );
    assert.doesNotMatch(block, /var\(--/,
        'no author colour token survives inside the version-pill remap');
});

test('the forced-colors remap follows the normal version-pill rule so it wins the cascade', () => {
    const normalPill = css.indexOf(`${SELECTOR} {`);
    const forcedPill = css.indexOf('color: Highlight;', normalPill);
    assert.notEqual(normalPill, -1, 'normal version-pill rule exists');
    assert.notEqual(forcedPill, -1, 'forced version-pill colour exists');
    assert.equal(forcedPill > normalPill, true,
        'equal-specificity forced rule must come after the normal rule');
});
