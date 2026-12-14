/**
 * PlexiScript remote-cursor name on-fill ink fallback regression.
 *
 * Follow-up audit to the PlexiStash quick-restore hover fix
 * (20190582, `.plexistash-version-quick-restore:hover` now falls back
 * to `#000`): scanning the committed tree for remaining scoped
 * white-ink `var()` fallbacks left one real failure.
 * `.plexiscript-remote-cursor-name` rests on the per-collaborator fill
 * editor.js sets inline (`tag.style.background`) from its fixed
 * `_cursorColor` palette, but declared the canonical on-fill ink
 * (`--color-primary-contrast`, black) with a `#fff` fallback. If the
 * token were absent, white ink sat below WCAG AA on every palette
 * fill. The `#000` fallback -- the token's own luminance -- clears AA
 * on all of them. Fills and geometry are unchanged. Other remaining
 * `var(..., #fff)` fallbacks are paper/surface backgrounds with dark
 * ink, or the PlexiStash dropzone label on its dark overlay.
 * Scalar CSS-text + numeric assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const scriptCss = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const editorJs = readFileSync(
    new URL('../../src/js/plexiscript/editor.js', import.meta.url), 'utf8');

const SELECTOR = '.plexiscript-remote-cursor-name';

/** Declaration body for an exact selector (comments stripped). */
function ruleFor(selector) {
    const plain = scriptCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

/** WCAG relative luminance of a #rrggbb hex colour. */
function luminanceHex(hex) {
    const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    assert.ok(m, `unsupported hex colour: ${hex}`);
    const lin = [m[1], m[2], m[3]].map((part) => {
        const srgb = parseInt(part, 16) / 255;
        return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastLuminance(a, b) {
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The fixed per-collaborator palette editor.js paints the tag with. */
function cursorPalette() {
    const m = editorJs.match(/var palette = \[([^\]]+)\]/);
    assert.ok(m, 'editor.js _cursorColor palette not found');
    const fills = [...m[1].matchAll(/#[0-9a-f]{6}\b/gi)].map((hit) => hit[0]);
    assert.ok(fills.length >= 2, `expected palette fills, got ${fills.length}`);
    return fills;
}

test('the remote-cursor label ink falls back to the token luminance, not white', () => {
    const rule = ruleFor(SELECTOR);
    assert.match(rule, /color:\s*var\(--color-primary-contrast,\s*#000\)/,
        'fallback must be #000, the luminance of --color-primary-contrast');
    assert.doesNotMatch(rule, /--color-primary-contrast,\s*(?:#fff|white)\b/,
        'a white fallback sat below WCAG AA on the palette fills');
});

test('--color-primary-contrast resolves to black in variables.css', () => {
    const m = variablesCss.match(/--color-primary-contrast:\s*oklch\(\s*([\d.]+)%/);
    assert.ok(m, '--color-primary-contrast definition not found');
    assert.equal(Number(m[1]), 0, '--color-primary-contrast must stay 0% lightness (black)');
});

test('black clears WCAG AA on every palette fill while white failed them all', () => {
    const black = luminanceHex('#000000');
    const white = luminanceHex('#ffffff');
    for (const fill of cursorPalette()) {
        const lum = luminanceHex(fill);
        const onBlack = contrastLuminance(black, lum);
        const onWhite = contrastLuminance(white, lum);
        assert.ok(onBlack >= 4.5,
            `black ink on ${fill} must clear AA 4.5:1, got ${onBlack.toFixed(2)}:1`);
        assert.ok(onWhite < 4.5,
            `white ink on ${fill} must stay below AA (the bug), got ${onWhite.toFixed(2)}:1`);
    }
});
