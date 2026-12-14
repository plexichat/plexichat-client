/**
 * PlexiStash version quick-restore hover on-accent ink fallback regression.
 *
 * Follow-up to the selected cell-picker fix (`.plexisum-cellpicker-cell
 * .is-selected`, cd9cb851): the audit of the remaining selected/active,
 * picker and toolbar surfaces found one more white ink fallback.
 * `.plexistash-version-quick-restore:hover:not(:disabled)` paints the
 * runtime accent fill (`--accent-color`, set to the same normalized
 * colour as `--accent` by theme-init) but declared the canonical
 * on-accent ink (`--text-on-accent`, aliasing the black
 * `--color-primary-contrast`) with a `#fff` fallback. If the token were
 * absent, white ink would sit at 3.22:1 on the #4f8cff fallback fill
 * and 1.72:1-2.34:1 on the themed accents, below WCAG AA's 4.5:1 for
 * the button label. It now falls back to `#000`, the token's
 * luminance, which clears AA on the fallback fill and on every themed
 * accent. Fills and geometry are unchanged. Ratios are computed from
 * the live tokens in variables.css, not hard-coded. Scalar CSS-text +
 * numeric assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const stashCss = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url), 'utf8');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const HOVER = '.plexistash-version-quick-restore:hover:not(:disabled)';
const FALLBACK_FILL = '#4f8cff';

/** Declaration block for one [data-theme="..."] selector (comments stripped). */
function themeBlock(theme) {
    const plain = variablesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `[data-theme="${theme}"] {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced theme block: ${theme}`);
    return plain.slice(open + 1, close);
}

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** Resolve a token in a theme, following var() aliases, theme block then :root. */
function resolveToken(theme, name) {
    const blocks = theme ? [themeBlock(theme), variablesCss] : [variablesCss];
    const read = (n) => {
        for (const block of blocks) {
            const m = block.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = read(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = read(inner[1].trim());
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

/** Linear sRGB channels for a #rrggbb hex colour. */
function hexToLinearRgb(hex) {
    const m = hex.match(/^#([0-9a-f]{6})$/i);
    assert.ok(m, `unsupported hex colour: ${hex}`);
    return [0, 2, 4].map((at) => {
        const srgb = parseInt(m[1].slice(at, at + 2), 16) / 255;
        return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
}

function luminanceOfLinearRgb([r, g, b]) {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function luminanceOklch(oklch) {
    return luminanceOfLinearRgb(oklchToLinearRgb(oklch));
}

function luminanceHex(hex) {
    return luminanceOfLinearRgb(hexToLinearRgb(hex));
}

function contrastLuminance(a, b) {
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const plain = stashCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        assert.notEqual(at, -1, `${selector} not found in plexistash.css`);
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(plain[prev])) prev -= 1;
        if (plain[prev] === ',') continue;
        const open = plain.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in plexistash.css`);
}

const BLACK_LUMINANCE = 0;
const WHITE_LUMINANCE = 1;

test('quick-restore hover keeps a dark fallback on the accent fill, not white', () => {
    const hover = ruleFor(HOVER);
    assert.match(hover, /background:\s*var\(--accent-color,\s*#4f8cff\);/,
        'the hover fill must stay the runtime accent with its #4f8cff fallback');
    assert.match(hover, /color:\s*var\(--text-on-accent,\s*#000\);/,
        'the hover ink must fall back to black');
    assert.doesNotMatch(hover, /color:[^;]*(#fff\b|white\b)/i,
        'a white fallback on the accent fill must not return');
});

test('white fallback ink failed AA on the fallback fill and every themed accent (non-vacuity)', () => {
    const fallbackRatio = contrastLuminance(WHITE_LUMINANCE, luminanceHex(FALLBACK_FILL));
    assert.ok(fallbackRatio < 4.5,
        `expected white to fail AA on ${FALLBACK_FILL}, got ${fallbackRatio.toFixed(2)}:1`);
    for (const theme of THEMES) {
        const fill = luminanceOklch(parseOklch(resolveToken(theme, '--accent')));
        const ratio = contrastLuminance(WHITE_LUMINANCE, fill);
        assert.ok(ratio < 4.5,
            `expected white to fail AA on ${theme} --accent, got ${ratio.toFixed(2)}:1`);
    }
});

test('black fallback clears AA on the fallback fill and every themed accent', () => {
    const fallbackRatio = contrastLuminance(BLACK_LUMINANCE, luminanceHex(FALLBACK_FILL));
    assert.ok(fallbackRatio >= 4.5,
        `expected black to clear AA on ${FALLBACK_FILL}, got ${fallbackRatio.toFixed(2)}:1`);
    for (const theme of THEMES) {
        const fill = luminanceOklch(parseOklch(resolveToken(theme, '--accent')));
        const ratio = contrastLuminance(BLACK_LUMINANCE, fill);
        assert.ok(ratio >= 4.5,
            `expected black to clear AA on ${theme} --accent, got ${ratio.toFixed(2)}:1`);
    }
});
