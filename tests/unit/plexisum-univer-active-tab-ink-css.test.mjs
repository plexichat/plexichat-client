/**
 * PlexiSum Univer active sheet-tab ink must follow the theme's active-label
 * token, not the raw accent fill token.
 *
 * The active tab used `color: var(--primary, #6c5ce7) !important`. --primary is
 * not declared anywhere in the committed tree, so the hardcoded purple always
 * won; the !important also pinned that fill ink so no theme, user sheet or
 * high-contrast adjustment could restyle it. --accent-ink is the declared ink
 * counterpart for active labels (the light theme deepens it for AA). The fix
 * removes !important from the ink declaration and keeps it only on the
 * bottom-edge state marker that must outrank Univer's own border.
 *
 * Scalar CSS/token string assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const univerCss = readFileSync(new URL('../../src/css/suite/plexisum-univer.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const resetCss = readFileSync(new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');
const plain = univerCss.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector (brace-balanced). */
function blockFor(css, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(css)) !== null) {
        const open = css.indexOf('{', match.index + match[0].length - 1);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        assert.fail(`unbalanced CSS block: ${selector}`);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

const ACTIVE_TAB = '.plexisum-univer-host .univer-sheet-bar-tab.active';

test('active sheet-tab ink uses the themed accent-ink token', () => {
    const block = blockFor(plain, ACTIVE_TAB);
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        'active tab label ink must come from --accent-ink');
    assert.doesNotMatch(block, /^\s*color:\s*var\(--primary\b/m,
        'raw --primary fill must not be used as label ink');
    assert.doesNotMatch(plain, /^\s*color:\s*var\(--primary,\s*#6c5ce7\)\s*!important\s*;/m,
        'no !important fill token pinned as ink anywhere in the Univer host');
});

test('the ink declaration is no longer !important; only the edge cue stays narrow', () => {
    const block = blockFor(plain, ACTIVE_TAB);
    const colorLine = block.split('\n').find((line) => /^\s*color:/.test(line));
    assert.ok(colorLine, 'active tab block declares color');
    assert.doesNotMatch(colorLine, /!important/, 'the ink override was removed');
    assert.match(block, /border-bottom-color:\s*var\(--primary,\s*#6c5ce7\)\s*!important\s*;/,
        'the bottom-edge state marker keeps its narrow Univer override');
    assert.equal((block.match(/!important/g) || []).length, 1,
        'exactly one narrow !important remains in the active tab rule');
});

test('--accent-ink is the declared active-label ink in every theme', () => {
    assert.match(variablesCss, /--accent-ink:\s*var\(--accent\)\s*;/,
        'root aliases --accent-ink to --accent');
    const light = variablesCss.slice(variablesCss.indexOf('[data-theme="light"]'));
    assert.match(light, /--accent-ink:\s*color-mix\(in oklch,\s*var\(--accent\),\s*black\s+45%\)\s*;/,
        'light theme deepens accent ink for AA');
});

test('legitimate accessibility guards remain intact', () => {
    assert.match(resetCss, /outline:\s*2px solid CanvasText\s*!important\s*;/,
        'forced-colors focus restoration untouched');
    assert.match(resetCss, /transition-duration:\s*0\.01ms\s*!important\s*;/,
        'reduced-motion cancellation untouched');
    assert.match(plain, /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
        'Univer reduced-motion guard still present');
});
