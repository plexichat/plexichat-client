/**
 * Category-rail fit guard for the emoji/sticker picker header.
 *
 * The rail (`.emoji-picker-tabs`) lives inside `.emoji-picker-header` in a
 * fixed 320px popover (capped at `100vw - 20px`). EmojiPicker renders up to
 * ten tabs: the optional `Server` category plus the nine unicode categories
 * in ui/pickers.js. StickerPicker reuses the same `.emoji-tab` class.
 *
 * With the old 30px tab floor the ten tabs needed
 * 10*30 + 9*2 (gap) + 2*3 (strip padding) = 324px against a 302px-wide strip
 * (320 - 2*1px border - 2*8px header padding): the last tab (Symbols) was
 * pushed 22px past the strip edge, visible only as a sliver, reachable by
 * scrolling a strip whose scrollbar is hidden. At a 320px CSS viewport the
 * popover cap shrinks the strip to 282px and even the nine-tab case
 * overflowed. Lower the floor to 24px - the WCAG 2.5.8 AA target-size
 * minimum, and the tabs are 32px tall - so `flex: 1 1 0` distributes the
 * strip evenly (27.8px per tab at desktop, 25.8px at 320px CSS width) and
 * every tab fits without scrolling; below ~302px viewport width the strip
 * still scrolls horizontally with targets never under 24px.
 *
 * Reads the stylesheets and renderer as text - scalar assertions only,
 * no DOM construction and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/components/emoji-picker.css'));
const reset = stripComments(read('src/css/base/reset.css'));
const js = read('src/js/ui/pickers.js');

/** Declaration block for an exact selector in a (possibly grouped) rule. */
function blockFor(source, selector) {
    for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

function pxIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

const picker = blockFor(css, '.emoji-picker');
const pickerW = pxIn(picker, 'width');
const border = Number(picker.match(/border:\s*([0-9.]+)px/)[1]);
const capGutter = Number(picker.match(/max-width:\s*calc\(100vw\s*-\s*([0-9.]+)px\)/)[1]);
const headerPad = pxIn(blockFor(css, '.emoji-picker-header'), 'padding');
const strip = blockFor(css, '.emoji-picker-tabs');
const stripPad = pxIn(strip, 'padding');
const stripGap = pxIn(strip, 'gap');
const tab = blockFor(css, '.emoji-tab');
const tabMin = pxIn(tab, 'min-width');
const tabH = pxIn(tab, 'height');

// Strip content-box width at a given popover width (border-box throughout).
const stripContent = (w) => w - 2 * border - 2 * headerPad - 2 * stripPad;
// EmojiPicker tab count: optional Server tab + unicode category keys.
const unicodeBlock = js.slice(js.indexOf('unicodeEmojis: {'), js.indexOf("\n    },", js.indexOf('unicodeEmojis: {')));
const unicodeCount = [...unicodeBlock.matchAll(/'([A-Za-z]+)':\s*\[/g)].length;
const maxTabs = unicodeCount + (/if \(hasServer\) categories\.push\('Server'\)/.test(js) ? 1 : 0);

test('premise: border-box strip hosts up to ten emoji tabs', () => {
    assert.match(reset, /box-sizing:\s*border-box/);
    assert.equal(unicodeCount, 9);
    assert.equal(maxTabs, 10);
    assert.equal(pickerW, 320);
    assert.equal(capGutter, 20);
    assert.match(tab, /flex:\s*1\s+1\s+0\s*;/);
    assert.match(strip, /overflow-x:\s*auto\s*;/);
});

test('the old 30px floor pushed the last tab past the strip edge', () => {
    // Desktop: 320px popover. 320px CSS viewport: cap gives a 300px popover.
    assert.equal(stripContent(320), 296);
    assert.equal(stripContent(Math.min(320, 320 - capGutter)), 276);
    const needOld = maxTabs * 30 + (maxTabs - 1) * stripGap;
    assert.equal(needOld, 318);
    assert.ok(needOld > stripContent(320), 'ten 30px tabs overflow the desktop strip by 22px');
    assert.ok(9 * 30 + 8 * stripGap > stripContent(300), 'nine 30px tabs overflow at 320px CSS width too');
});

test('the 24px floor fits every tab at desktop and 320px CSS width', () => {
    assert.equal(tabMin, 24, 'tab floor is the WCAG 2.5.8 24px minimum, not the old 30px');
    assert.ok(tabH >= 24, 'tab height also meets the 24px target minimum');
    for (const w of [320, Math.min(320, 320 - capGutter)]) {
        const content = stripContent(w);
        const need = maxTabs * tabMin + (maxTabs - 1) * stripGap;
        assert.ok(need <= content, `tabs fit the ${content}px strip at popover ${w}px`);
        const flexW = (content - (maxTabs - 1) * stripGap) / maxTabs;
        assert.ok(flexW >= 24, `evenly distributed tab width ${flexW}px stays >= 24px`);
    }
});

test('the fix is scoped to the tab floor: strip and header geometry unchanged', () => {
    assert.equal(stripPad, 3);
    assert.equal(headerPad, 8);
    assert.equal(stripGap, 2);
    assert.equal(tabH, 32);
});
