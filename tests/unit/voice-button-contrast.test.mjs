/**
 * Voice control button contrast regression.
 *
 * `.voice-btn.active` and `.voice-btn.danger` (the voice panel's Push-to-Talk /
 * Video / Screen toggles and the Disconnect button, see src/js/voice/media.js)
 * paint an 18px Phosphor glyph on a solid --error fill. They used to paint it
 * with literal `white`. Computed from the live tokens:
 *
 *   white on --error (dark themes) = ~3.43:1 — below AA's 4.5:1 for the glyph
 *
 * The project treats these font icon glyphs as text (the same way the 14px
 * `ph-x` on the friend decline button was judged), so the 4.5:1 text floor
 * applies, not the 3:1 non-text floor. The fix switches the glyph to the
 * theme-aware page ink --bg-primary (the token .btn-danger / .btn-decline
 * already use). It is near-black on the light --error fill of the dark themes
 * and near-white on the darkened light-theme fill, clearing AA in every theme
 * while the fill stays untouched. A constant black would fail the light theme
 * (~3.19:1), so the themed token is required.
 *
 * Ratios are computed from variables.css (OKLCH -> linear sRGB -> WCAG
 * luminance), not hard-coded, so future token drift fails here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const buttonsCss = readFileSync(new URL('../../src/css/components/buttons.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** The CSS text for one theme block (or the root palette when t is null). */
function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

/** Resolve a token in a theme, following var() aliases, falling back to :root. */
function resolveToken(theme, name) {
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
    const read = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = read(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = read(inner[1]);
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
}

/** WCAG relative luminance of an OKLCH color (linear RGB, no gamma). */
function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const themes = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const white = { L: 1, C: 0, h: 0 }; // the `white` keyword
const black = { L: 0, C: 0, h: 0 }; // constant black — the wrong fix for the light theme
const selectors = ['.voice-btn.active', '.voice-btn.danger'];

/** Declaration block for an exact selector (comments stripped).
 *  Line-anchored so the base `.voice-btn` rule is not mistaken for these. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('white voice-button glyphs failed AA on the dark-theme error fill', () => {
    for (const theme of themes.filter((t) => t !== 'light')) {
        const fill = parseOklch(resolveToken(theme, '--error'));
        const before = contrast(white, fill);
        assert.ok(before < 4.5, `expected old white glyph to fail AA in ${theme ?? 'root'}: ${before.toFixed(2)}:1`);
    }
    for (const selector of selectors) {
        assert.doesNotMatch(blockFor(buttonsCss, selector), /color:\s*white\s*;/);
    }
});

test('both voice-button variants use theme-aware ink and keep the error fill', () => {
    for (const selector of selectors) {
        const block = blockFor(buttonsCss, selector);
        assert.match(block, /color:\s*var\(--bg-primary\)\s*;/, `${selector} must use --bg-primary`);
        assert.match(block, /background:\s*var\(--error\)\s*;/, `${selector} must keep its --error fill`);
    }
});

test('page ink clears AA on the error fill in every theme', () => {
    for (const theme of themes) {
        const ink = parseOklch(resolveToken(theme, '--bg-primary'));
        const fill = parseOklch(resolveToken(theme, '--error'));
        const after = contrast(ink, fill);
        assert.ok(after >= 4.5, `voice glyph contrast failed AA in ${theme ?? 'root'}: ${after.toFixed(2)}:1`);
    }
});

test('a constant black would fail the light theme, so the themed token is required', () => {
    const fill = parseOklch(resolveToken('light', '--error'));
    assert.ok(contrast(black, fill) < 4.5, 'black glyph should fail AA on the light-theme error fill');
});
