/**
 * Unread-count badge numeric stability regression.
 *
 * `.unread-count-badge` is the per-channel unread pill; its digit label
 * changes as messages arrive. The badge had no numeric font feature, so its
 * proportional digits made the pill width and the centred label jitter on
 * each update (notably across the 9 -> 10 and 99 -> 100 boundaries). Match the
 * tabular-nums pattern already used for the reaction count in messages.css so
 * the changing count stays put. Appearance (tokens, pill box, spacing) is
 * unchanged.
 *
 * String/scalar CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const badgeCss = readFileSync(
    new URL('../../src/css/components/badges.css', import.meta.url),
    'utf8',
);
const messageCss = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const tokensCss = readFileSync(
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

test('unread-count badge keeps its changing digits on a tabular metric', () => {
    const block = ruleFor(badgeCss, '.unread-count-badge');
    assert.match(
        block,
        /font-variant-numeric:\s*tabular-nums\s*;/,
        'the changing count must use tabular digits so the pill does not jitter',
    );
    assert.doesNotMatch(
        block,
        /font-feature-settings:/,
        'use the established font-variant-numeric pattern, not raw feature tags',
    );
});

test('declaration matches the pattern used for the reaction count', () => {
    assert.match(
        ruleFor(messageCss, '.reaction-count'),
        /font-variant-numeric:\s*tabular-nums\s*;/,
    );
    assert.equal(
        /font-variant-numeric:\s*tabular-nums\s*;/.test(
            ruleFor(badgeCss, '.unread-count-badge'),
        ),
        true,
    );
});

test('badge appearance is preserved', () => {
    const block = ruleFor(badgeCss, '.unread-count-badge');
    assert.match(block, /background:\s*var\(--accent\)\s*;/);
    assert.match(block, /font-size:\s*var\(--text-2xs\)\s*;/);
    assert.match(block, /font-weight:\s*700\s*;/);
    assert.match(block, /line-height:\s*var\(--leading-tight\)\s*;/);
    assert.match(block, /min-width:\s*18px\s*;/);
    assert.match(block, /height:\s*18px\s*;/);
    assert.match(block, /padding:\s*2px 6px\s*;/);
    assert.match(block, /border-radius:\s*10px\s*;/);
});

test('the added declaration is token-neutral and the original shadow is intact', () => {
    const block = ruleFor(badgeCss, '.unread-count-badge');
    assert.match(tokensCss, /--text-2xs:/);
    assert.match(tokensCss, /--leading-tight:/);
    // The pre-existing decorative shadow is untouched by this fix.
    assert.match(block, /box-shadow:\s*0 2px 4px rgb\(0, 0, 0, 0\.2\)\s*;/);
    const numericLine = block.split('\n').find((l) => l.includes('font-variant-numeric'));
    assert.equal(numericLine.trim(), 'font-variant-numeric: tabular-nums;');
    assert.doesNotMatch(numericLine, /#|rgba?\(|hsla?\(/);
});
