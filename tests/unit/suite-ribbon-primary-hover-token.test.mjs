/**
 * Primary ribbon button hover-fill regression.
 *
 * `.suite-ribbon-btn.is-primary` rests on `background: var(--accent)` (same
 * specificity as the generic `.suite-ribbon-btn:hover`, and declared after it),
 * so its hover rule is the only thing that can change the primary fill. That
 * rule used `background: var(--accent-strong, var(--accent))`, but
 * `--accent-strong` is not defined anywhere in src/css — the fallback won, so
 * the hovered primary fill was identical to the resting fill: zero hover
 * feedback on a primary button.
 *
 * The fix uses `--accent-hover`, the canonical theme-defined hover accent
 * already used by `.btn-primary:hover` / theme-next. Static string/scalar
 * assertions only — no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shell = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
);
const variables = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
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

test('primary ribbon hover uses the defined --accent-hover token', () => {
    const hover = ruleFor(shell, '.suite-ribbon-btn.is-primary:hover');
    assert.match(hover, /background:\s*var\(--accent-hover\)\s*;/);
});

test('primary ribbon hover no longer relies on the undefined --accent-strong', () => {
    const hover = ruleFor(shell, '.suite-ribbon-btn.is-primary:hover');
    assert.doesNotMatch(hover, /--accent-strong/, 'dead token made hover a no-op');
});

test('resting primary fill and hover fill are distinct tokens', () => {
    const resting = ruleFor(shell, '.suite-ribbon-btn.is-primary');
    assert.match(resting, /background:\s*var\(--accent\)\s*;/);
    assert.match(variables, /--accent-hover\s*:/, 'hover token must be theme-defined');
});
