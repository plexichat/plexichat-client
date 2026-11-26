/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiScript autocomplete
 * completion popup (`.plexiscript-completion-item`, built in runpanel.js).
 *
 * runpanel.js toggles `.active` on the arrow-key-selected suggestion. CSS used
 * one grouped rule for `:hover` and `.active`, so both painted the identical
 * `rgb(99 102 241 / 0.2)` fill: a pointer resting on any suggestion looked
 * exactly like the one the arrow keys had selected, and neither state had a
 * shape cue for greyscale / colour-blind readers.
 *
 * The fix splits the rule: hover keeps a neutral token-backed fill, while the
 * active row gets an accent-soft fill plus an inset left bar (box-shadow) as a
 * non-colour cue. All original ink tokens are untouched. Scalar string/attribute
 * assertions only - no DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/runpanel.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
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

test('hover and keyboard-active completion rows no longer share one fill rule', () => {
    assert.doesNotMatch(
        css,
        /\.plexiscript-completion-item:hover\s*,\s*\.plexiscript-completion-item\.active\s*\{/,
        'the grouped hover/active rule must be split',
    );
    assert.ok(ruleFor('.plexiscript-completion-item:hover'), 'hover rule exists');
    assert.ok(ruleFor('.plexiscript-completion-item.active'), 'active rule exists');
});

test('active row carries an inset left bar as a non-colour cue', () => {
    assert.match(
        ruleFor('.plexiscript-completion-item.active'),
        /box-shadow:\s*inset 3px 0 0 var\(--accent/,
        'the selected row must be marked by shape, not hue alone',
    );
    assert.doesNotMatch(
        ruleFor('.plexiscript-completion-item:hover'),
        /box-shadow/,
        'idle hover must carry no selection bar',
    );
});

test('active fill is token-backed and distinct from the hover fill', () => {
    const active = ruleFor('.plexiscript-completion-item.active');
    const hover = ruleFor('.plexiscript-completion-item:hover');
    assert.match(active, /background:\s*var\(--accent-soft\b/);
    assert.match(hover, /background:\s*var\(--bg-hover\b/);
    const activeBg = active.match(/background:\s*([^;]+);/)[1].trim();
    const hoverBg = hover.match(/background:\s*([^;]+);/)[1].trim();
    assert.notEqual(activeBg, hoverBg, 'selected and hovered rows must not paint identically');
});

test('completion popup still marks the keyboard-active row from arrow keys', () => {
    assert.match(js, /var active = popup\.querySelector\("\.active"\)/);
    assert.match(js, /classList\.remove\("active"\)/);
    assert.match(js, /items\[next\]\.classList\.add\("active"\)/);
});
