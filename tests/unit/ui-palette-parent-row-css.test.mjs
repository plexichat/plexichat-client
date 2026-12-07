/**
 * Regression: the shared command palette (src/js/ui/palette-core.js) tags rows
 * that drill into a submenu with `.pcx-palette-item--parent`, but the committed
 * palette stylesheets had no rule for that modifier. Parent rows therefore
 * rendered like leaf rows apart from the small trailing `›` arrow, making the
 * submenu affordance easy to miss.
 *
 * The fix gives the parent row's label the primary text token and a heavier
 * weight. Scalar text/attribute assertions only -- no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cssPaths = [
    '../../src/css/components/command-palette.css',
    '../../src/css/components/palette-core.css',
];
const paletteJs = readFileSync(
    new URL('../../src/js/ui/palette-core.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(css, selector) {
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
    throw new Error(`${selector} not found`);
}

test('palette JS tags submenu rows with the parent modifier', () => {
    assert.equal(
        paletteJs.includes("item.classList.add('pcx-palette-item--parent');"),
        true,
    );
});

for (const rel of cssPaths) {
    const css = readFileSync(new URL(rel, import.meta.url), 'utf8');

    test(`${rel}: parent label has a token-backed style`, () => {
        const body = ruleFor(css, '.pcx-palette-item--parent .pcx-palette-item-label');
        assert.equal(body.includes('color: var(--text-primary);'), true,
            'the label must use the primary text token');
        assert.equal(body.includes('font-weight: 600;'), true,
            'the submenu affordance must not rely on the arrow glyph alone');
    });

    test(`${rel}: base item rule is unchanged`, () => {
        const base = ruleFor(css, '.pcx-palette-item');
        assert.equal(base.includes('color: var(--text-secondary);'), true);
        assert.equal(base.includes('min-height: 36px;'), true);
    });
}
