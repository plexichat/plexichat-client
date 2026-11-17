/**
 * Mobile breakpoint audit for PlexiSum.
 *
 * plexisum.css historically had no media queries at all: the ribbon and the
 * overlay panels kept their desktop geometry on every screen, and the sheet
 * clipped the columns beyond the fold. This test verifies the two breakpoints
 * that now make the workspace usable on tablets and phones, and — mirroring
 * css-style-budget.test.mjs — checks that the new selectors stay inside the
 * project's selector budget.
 *
 * It deliberately does NOT assert a min-height override: the 320px/480px grid
 * host floors are load-bearing (css-layout-floors.test.mjs and the PlexiSum
 * e2e mobile spec depend on them) and must survive the responsive pass.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8');

/** Body of the first `@media <query>` block, or '' when absent. */
function mediaBlock(query) {
    const start = css.indexOf(`@media ${query}`);
    if (start === -1) return '';
    const open = css.indexOf('{', start);
    if (open === -1) return '';
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    return '';
}

const tablet = mediaBlock('(width <= 1024px)');
const phone = mediaBlock('(width <= 600px)');

test('PlexiSum declares tablet and phone breakpoints', () => {
    assert.ok(tablet, 'expected @media (width <= 1024px) in plexisum.css');
    assert.ok(phone, 'expected @media (width <= 600px) in plexisum.css');
});

test('tablet layout scrolls the sheet and the command ribbon horizontally', () => {
    assert.match(tablet, /\.plexisum-grid-host\s*\{[^}]*overflow-x:\s*auto/);
    assert.match(tablet, /\.plexisum-grid-host\s*\{[^}]*overscroll-behavior-x:\s*contain/);
    assert.match(tablet, /\.plexisum-column-headers\s*\{[^}]*min-width:\s*max-content/);
    assert.match(tablet, /\.plexisum-ribbon\s*\{[^}]*flex-wrap:\s*nowrap/);
    assert.match(tablet, /\.plexisum-ribbon\s*\{[^}]*overflow-x:\s*auto/);
    assert.match(tablet, /\.plexisum-ribbon-group\s*\{[^}]*flex:\s*0 0 auto/);
});

test('phone layout turns side panels into collapsible bottom sheets', () => {
    assert.match(phone, /\.plexisum-panel\s*\{[^}]*inset:\s*auto/);
    assert.match(phone, /\.plexisum-panel\s*\{[^}]*max-height:\s*38dvh/);
    assert.match(phone, /\.plexisum-panel:is\(:hover,\s*:focus-within\)\s*\{[^}]*max-height:\s*78dvh/);
    assert.match(phone, /\.plexisum-panel-body\s*\{[^}]*max-height:\s*22dvh/);
    assert.match(phone, /\.plexisum-panel:is\(:hover,\s*:focus-within\)\s*\.plexisum-panel-body\s*\{[^}]*max-height:\s*60dvh/);
    assert.match(phone, /\.plexisum-grid-host\s*\{[^}]*overflow-x:\s*auto/);
    assert.match(phone, /\.plexisum-dialog\s*\{[^}]*width:\s*100%/);
});

test('the responsive rules never override the load-bearing height floors', () => {
    assert.doesNotMatch(tablet + phone, /min-height:\s*0\b/);
    assert.doesNotMatch(tablet + phone, /\.plexisum-grid-host\s*\{[^}]*min-height:/);
    assert.doesNotMatch(tablet + phone, /\.plexisum-univer-host\s*\{[^}]*min-height:/);
});

/** Split on a separator only at parenthesis depth zero. */
function splitTopLevel(source, separator) {
    const parts = [];
    let depth = 0;
    let current = '';
    for (const ch of source) {
        if (ch === '(') depth += 1;
        else if (ch === ')') depth -= 1;
        if (ch === separator && depth === 0) {
            parts.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
}

test('the new selectors stay inside the stylesheet selector budget', () => {
    // Same ceilings as css-style-budget.test.mjs, applied only to the rules
    // introduced by the responsive pass.
    const blocks = `${tablet}\n${phone}`.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
    const selectors = [...blocks.matchAll(/(^|[};])\s*([^{};]+)\s*\{/g)]
        .map((match) => match[2].trim())
        .flatMap((prelude) => splitTopLevel(prelude, ','));

    assert.ok(selectors.length >= 10, `expected the responsive selectors, found ${selectors.length}`);
    for (const selector of selectors) {
        const compounds = splitTopLevel(selector, ' ')
            .filter(Boolean)
            .reduce((parts, part) => parts.concat(splitTopLevel(part, '>').flatMap((p) => splitTopLevel(p, '+'))), [])
            .filter(Boolean);
        assert.ok(compounds.length <= 4, `${selector}: ${compounds.length} compounds (max 4)`);
        assert.doesNotMatch(selector, /(^|[\s>+~])\*/, `${selector}: universal selector`);
        assert.doesNotMatch(selector, /:has\(/, `${selector}: unbounded :has() argument`);
        const classLike = (selector.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+(\([^)]*\))?/g) || []).length;
        assert.ok(classLike <= 5, `${selector}: ${classLike} class-like tokens (max 5)`);
    }
});
