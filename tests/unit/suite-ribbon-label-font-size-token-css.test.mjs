/**
 * Regression: the suite ribbon group labels ("Create" / "Find" / "Account"
 * in suite.html) rendered at a hard-coded 10px, bypassing the type-scale
 * tokens in variables.css and sitting below the 11px floor of --text-2xs,
 * the token defined for micro labels (badges, timestamps, counts). A px
 * size also stays fixed when the root/rem-based text around it (e.g. the
 * sibling .suite-ribbon-btn at 0.82rem) scales up at larger text settings.
 * Take the micro-label size from --text-2xs (0.6875rem = 11px) instead,
 * keeping the uppercase caps styling and single-line layout unchanged.
 *
 * Reads the stylesheets from the working tree — string/scalar assertions
 * only, no DOM / happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shellCss = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
);
const tokensCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const suiteHtml = readFileSync(
    new URL('../../src/suite.html', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('suite ribbon group label uses the --text-2xs type-scale token', () => {
    const label = ruleFor(shellCss, '.suite-ribbon-label');
    assert.match(
        label,
        /font-size:\s*var\(--text-2xs\)\s*;/,
        'ribbon group label must take its size from the --text-2xs token',
    );
    assert.doesNotMatch(
        label,
        /font-size:\s*10px\s*;/,
        'no hard-coded sub-token 10px font-size remains',
    );

    // --text-2xs resolves to 0.6875rem (11px): the micro-label floor.
    assert.match(tokensCss, /--text-2xs:\s*0\.6875rem\b/, '--text-2xs must resolve to 11px');
});

test('ribbon caps styling, single-line layout and responsive hide are preserved', () => {
    const label = ruleFor(shellCss, '.suite-ribbon-label');
    assert.match(label, /font-weight:\s*600\s*;/, 'semibold caps weight preserved');
    assert.match(label, /letter-spacing:\s*0\.06em\s*;/, 'caps tracking preserved');
    assert.match(label, /text-transform:\s*uppercase\s*;/, 'uppercase preserved');
    assert.match(label, /white-space:\s*nowrap\s*;/, 'single-line labels preserved');

    // The narrow-viewport rule that hides the labels stays intact.
    assert.match(shellCss, /\.suite-ribbon-label \{ display: none; \}/);

    // The labels carry real group names in the ribbon markup.
    assert.match(suiteHtml, /<span class="suite-ribbon-label">Create<\/span>/);
    assert.match(suiteHtml, /<span class="suite-ribbon-label">Find<\/span>/);
    assert.match(suiteHtml, /<span class="suite-ribbon-label">Account<\/span>/);
});
