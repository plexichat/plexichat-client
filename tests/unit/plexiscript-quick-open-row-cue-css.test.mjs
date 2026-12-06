/**
 * The PlexiScript quick-open list marks its keyboard-active row with `.active`
 * (both quick-open.js and quick-open-palette.js toggle it from `activeIndex`).
 * CSS used one grouped rule for `:hover` and `.active`, so both painted the
 * identical `rgb(99 102 241 / 0.2)` fill: a pointer resting on any row looked
 * exactly like the row the arrow keys had selected, and neither state had a
 * shape cue for greyscale / colour-blind readers.
 *
 * The fix splits the rule: hover keeps a neutral token-backed fill, while the
 * active row gets an accent-soft fill plus an inset left bar (box-shadow) as a
 * non-colour cue. Scalar string/attribute assertions only — no DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/quick-open.js', import.meta.url),
    'utf8',
);
const jsPalette = readFileSync(
    new URL('../../src/js/plexiscript/quick-open-palette.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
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
    throw new Error(`${selector} not found in plexiscript.css`);
}

test('hover and keyboard-active quick-open rows no longer share one fill rule', () => {
    assert.doesNotMatch(
        css,
        /\.plexiscript-quick-open-row:hover\s*,\s*\.plexiscript-quick-open-row\.active\s*\{/,
        'the grouped hover/active rule must be split',
    );
    assert.ok(ruleFor('.plexiscript-quick-open-row:hover'), 'hover rule exists');
    assert.ok(ruleFor('.plexiscript-quick-open-row.active'), 'active rule exists');
});

test('active row carries an inset left bar as a non-colour cue', () => {
    const active = ruleFor('.plexiscript-quick-open-row.active');
    assert.match(
        active,
        /box-shadow:\s*inset 3px 0 0 var\(--accent/,
        'the selected row must be marked by shape, not hue alone',
    );
    assert.doesNotMatch(
        ruleFor('.plexiscript-quick-open-row:hover'),
        /box-shadow/,
        'idle hover must carry no selection bar',
    );
});

test('active fill is token-backed and distinct from the hover fill', () => {
    const active = ruleFor('.plexiscript-quick-open-row.active');
    const hover = ruleFor('.plexiscript-quick-open-row:hover');
    assert.match(active, /background:\s*var\(--accent-soft\b/);
    assert.match(hover, /background:\s*var\(--bg-hover\b/);
    const activeBg = active.match(/background:\s*([^;]+);/)[1].trim();
    const hoverBg = hover.match(/background:\s*([^;]+);/)[1].trim();
    assert.notEqual(activeBg, hoverBg, 'selected and hovered rows must not paint identically');
});

test('both quick-open implementations still mark the keyboard-active row', () => {
    assert.match(js, /i === activeIndex \? ' active' : ''/);
    assert.match(jsPalette, /index === activeIndex \? ' active' : ''/);
});
