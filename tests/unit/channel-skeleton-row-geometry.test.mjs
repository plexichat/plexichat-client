/**
 * Channel-list boot skeleton geometry — scalar CSS assertions only.
 *
 * `renderSkeletonChannels()` paints `.skeleton-channel-row` placeholders into
 * `#channel-list` while the server's channels load, then `renderChannelList()`
 * replaces them with real `.channel-item` rows. The placeholder was 36px tall
 * with a 4px vertical margin, but a real row is 35px tall (14px text at the
 * 1.5 body line-height plus 7px vertical padding) with a 1px margin, so five
 * placeholders reserved ~20px more than the list that replaced them and the
 * sidebar jumped on every load. The row now mirrors the final channel row's
 * box. Read the stylesheets directly: string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const mainCss = strip(read('../../src/css/layout/main-content.css'));
const sidebarCss = strip(read('../../src/css/layout/sidebar.css'));
const variablesCss = strip(read('../../src/css/base/variables.css'));
const resetCss = strip(read('../../src/css/base/reset.css'));
const skeletonJs = read('../../src/js/ui/skeleton.js');

/**
 * Declaration block of an exact `selector { ... }` rule. Anchored to a rule
 * boundary so `.channel-item` cannot match the tail of a composed selector
 * such as `.channel-sidebar.compact .channel-item`.
 */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', match.index);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

/** First `<prop>: <value>;` declaration in a CSS block, trimmed. */
function decl(block, prop) {
    const match = block.match(new RegExp(`${prop}:\\s*([^;]+);`));
    assert.ok(match, `missing declaration: ${prop}`);
    return match[1].trim();
}

const ROOT_FONT_PX = 16;

/** Resolve a raw token value (`0.875rem`, `1.5`, ...) to a number. */
function token(numberOrLength) {
    const value = numberOrLength.trim();
    if (value.endsWith('rem')) return Number.parseFloat(value) * ROOT_FONT_PX;
    return Number.parseFloat(value);
}

/** Resolve `--token` from variables.css (rem values use the 16px root size). */
function tokenValue(name) {
    const match = variablesCss.match(new RegExp(`\\${name}:\\s*([^;]+);`));
    assert.ok(match, `missing design token: ${name}`);
    return token(match[1]);
}

/** Resolve a length declaration (`7px` or `var(--token)`) to pixels. */
function lengthPx(value) {
    const trimmed = value.trim();
    const varMatch = trimmed.match(/^var\((--[\w-]+)\)$/);
    if (varMatch) return tokenValue(varMatch[1]);
    return token(trimmed);
}

test('the skeleton loader still emits the class the geometry rule targets', () => {
    assert.match(skeletonJs, /skeleton-channel-row/,
        'renderSkeletonChannels must emit .skeleton-channel-row');
});

test('boot skeleton row reserves the final channel row height', () => {
    const skeleton = blockFor(mainCss, '.skeleton-channel-row');
    const item = blockFor(sidebarCss, '.channel-item');
    const body = blockFor(resetCss, 'body');

    const padY = lengthPx(decl(item, 'padding').split(/\s+/)[0]);
    const lineBox = lengthPx(decl(item, 'font-size'))
        * tokenValue(decl(body, 'line-height').match(/var\((--[\w-]+)\)/)[1]);
    const finalRowHeight = padY * 2 + lineBox;

    assert.equal(lengthPx(decl(skeleton, 'height')), finalRowHeight,
        'placeholder height must equal padding + text line box of a real channel row');
});

test('boot skeleton row keeps the final channel row margins', () => {
    const skeleton = blockFor(mainCss, '.skeleton-channel-row');
    const item = blockFor(sidebarCss, '.channel-item');
    assert.equal(decl(skeleton, 'margin'), decl(item, 'margin'),
        'vertical rhythm and inset must match the rows being replaced');
});

test('channel skeleton rule uses no hard-coded colours', () => {
    const skeleton = blockFor(mainCss, '.skeleton-channel-row');
    assert.doesNotMatch(skeleton, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
        'theme-aware tokens only');
});
