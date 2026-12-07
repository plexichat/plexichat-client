/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiScribe outline panel
 * (`.plexiscribe-toc-row`, built in src/js/plexiscribe/outline.js).
 *
 * outline.js toggles `.active` on the row for the heading currently in view
 * and also sets `aria-current="location"`. CSS used one grouped rule for
 * `:hover` and `.active`, so both painted the identical `rgb(99 102 241 /
 * 0.14)` fill: the active heading had no shape/text cue for greyscale or
 * colour-blind readers.
 *
 * The fix keeps the grouped background rule (and the accent link ink) intact
 * and adds an inset left bar (box-shadow) on `.active` only as a non-colour
 * cue. Scalar string/attribute assertions only - no DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscribe/outline.js', import.meta.url),
    'utf8',
);

/** Declaration body of a standalone (non-grouped) exact selector rule. */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue; // grouped prelude, not a standalone rule
        const open = css.indexOf('{', at);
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
    throw new Error(`${selector} not found in plexiscribe.css`);
}

/** Body of the grouped hover/active background rule. */
function groupedRuleBody() {
    const start = css.indexOf(
        '.plexiscribe-outline-list .plexiscribe-toc-row:hover,',
    );
    assert.ok(start !== -1, 'expected the grouped hover/active rule');
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    return css.slice(open + 1, close);
}

test('active outline row carries an inset left bar as a non-colour cue', () => {
    assert.match(
        ruleFor('.plexiscribe-outline-list .plexiscribe-toc-row.active'),
        /box-shadow:\s*inset 3px 0 0 var\(--accent/,
        'the current heading must be marked by shape, not hue alone',
    );
});

test('idle hover keeps no selection bar', () => {
    assert.doesNotMatch(groupedRuleBody(), /box-shadow/);
    assert.match(groupedRuleBody(), /background:\s*rgb\(99 102 241 \/ 0\.14\)/);
});

test('active link ink and JS active toggle remain intact', () => {
    // The active link keeps its theme-aware accent ink (raw --accent fails AA
    // on the light wash). Only the shape cue was added; the ink is untouched.
    assert.match(
        css,
        /\.plexiscribe-outline-list \.plexiscribe-toc-row\.active a\s*\{\s*color:\s*var\(--accent-ink\)\s*;/,
        'existing accent link cue is untouched',
    );
    assert.match(js, /row\.classList\.toggle\('active', i === index\)/);
    assert.match(js, /row\.setAttribute\('aria-current', 'location'\)/);
});
