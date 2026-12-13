/**
 * WCAG 1.4.10 reflow guard for the chat composer toolbar.
 *
 * `.composer-toolbar` (src/app.html) holds ten 32px icon buttons plus a
 * divider in `.composer-tools-left` and the 34px send button in
 * `.composer-tools-right`. The composer itself is `flex: 1; min-width: 0`
 * and `overflow: visible`, so when the content column is narrower than the
 * left group's min-content width the extra buttons painted outside the
 * squircle and pushed the send button out of reach. Only
 * `body.mobile-layout` had a horizontal-scroll fallback; the desktop layout
 * had none.
 *
 * These tests read the stylesheets directly - string/scalar assertions only,
 * no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const INPUTS_CSS = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);
const RESPONSIVE_CSS = readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);

/**
 * Declaration blocks for every rule whose selector list ends in `selector`
 * (comments stripped, line-anchored). A selector can be declared more than
 * once - e.g. `.composer-tools-right` first shares a rule with
 * `.composer-tools-left` and then gets its own - so callers receive all of
 * them joined in cascade order.
 */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    const blocks = [];
    for (let match = re.exec(plain); match; match = re.exec(plain)) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        blocks.push(plain.slice(open + 1, close));
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks.join('\n');
}

test('the formatting group shrinks and scrolls instead of overflowing', () => {
    const left = blockFor(INPUTS_CSS, '.composer-tools-left');
    assert.match(left, /flex:\s*1\s+1\s+auto\s*;/, 'the group takes leftover width and may shrink');
    assert.match(left, /min-width:\s*0\s*;/, 'a flex child must opt out of the min-content floor');
    assert.match(left, /overflow-x:\s*auto\s*;/, 'overflowing buttons must stay reachable');
    assert.match(left, /flex-wrap:\s*nowrap\s*;/, 'buttons keep their size on one scrollable line');
});

test('the send group keeps its intrinsic width', () => {
    const right = blockFor(INPUTS_CSS, '.composer-tools-right');
    assert.match(right, /flex:\s*0\s+0\s+auto\s*;/, 'send must not shrink or grow away');
    assert.doesNotMatch(right, /display:\s*none\s*;/, 'send stays visible');
});

test('the scrollport leaves a gutter so focus rings are not clipped', () => {
    const left = blockFor(INPUTS_CSS, '.composer-tools-left');
    const padding = left.match(/padding:\s*(\d+)px\s*;/);
    assert.ok(padding, 'expected a px padding on the scrollport');
    assert.ok(
        Number(padding[1]) >= 4,
        'the 2px outline at 2px offset needs a 4px gutter to render inside the scrollport',
    );
    const margin = left.match(/margin:\s*-(\d+)px\s*;/);
    assert.ok(margin, 'the gutter must be cancelled by a matching negative margin');
    assert.equal(
        Number(margin[1]),
        Number(padding[1]),
        'the gutter must not change the toolbar geometry',
    );
});

test('mobile keeps its touch-sized scroll fallback', () => {
    const mobile = blockFor(RESPONSIVE_CSS, 'body.mobile-layout .composer-tools-left');
    assert.match(mobile, /overflow-x:\s*auto\s*;/);
    assert.match(mobile, /flex-wrap:\s*nowrap\s*;/);

    const touch = blockFor(RESPONSIVE_CSS, 'body.mobile-layout .composer .icon-btn');
    assert.match(touch, /min-width:\s*44px\s*;/);
    assert.match(touch, /min-height:\s*44px\s*;/);
});
