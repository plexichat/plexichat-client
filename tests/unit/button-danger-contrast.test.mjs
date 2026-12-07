/**
 * Danger-button label contrast regression.
 *
 * `.btn-danger` paints its 14px (--text-sm) labels — "Delete", "Revoke",
 * "Submit Report", … — on a solid --color-danger fill. It used to paint them
 * with literal `white`. On the dark-theme --danger fill (oklch(66% 0.21
 * 25deg)) white lands at ~3.43:1, below WCAG AA's 4.5:1 for small text.
 *
 * The fix reuses the theme-aware page-ink token --bg-primary, the same ink
 * `.owner-badge` already uses on its semantic fill. Because --bg-primary is
 * near-black in the dark themes and near-white in the light theme, it flips
 * in lockstep with the semantic fills (which do the opposite) and clears AA
 * in every theme. The fill itself is unchanged.
 *
 * Ratios are computed from the live tokens in variables.css (OKLCH -> linear
 * sRGB -> WCAG luminance), not hard-coded, so future token drift fails here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const buttonsCss = readFileSync(new URL('../../src/css/components/buttons.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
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

/** Resolve a token in a theme, following var() aliases and falling back to :root. */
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
const white = { L: 1, C: 0, h: 0 }; // #fff / the `white` keyword

/** Declaration block for an exact selector (comments stripped). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('white danger-button labels failed AA on the dark-theme fills', () => {
    const darkFills = themes
        .filter((theme) => theme !== 'light')
        .map((theme) => parseOklch(resolveToken(theme, '--danger')));
    for (const fill of darkFills) {
        const before = contrast(white, fill);
        assert.ok(before < 4.5, `expected old white label to fail AA, got ${before.toFixed(2)}:1`);
    }
    assert.doesNotMatch(blockFor(buttonsCss, '.btn-danger'), /color:\s*white\s*;/);
});

test('danger button uses the theme-aware page ink and keeps its fill', () => {
    const block = blockFor(buttonsCss, '.btn-danger');
    assert.match(block, /color:\s*var\(--bg-primary\)\s*;/);
    assert.match(block, /background:\s*var\(--color-danger\)\s*;/);
});

test('page ink clears AA on the danger fill in every theme', () => {
    for (const theme of themes) {
        const ink = parseOklch(resolveToken(theme, '--bg-primary'));
        const fill = parseOklch(resolveToken(theme, '--danger'));
        const after = contrast(ink, fill);
        assert.ok(after >= 4.5, `danger label contrast failed AA in ${theme ?? 'root'}: ${after.toFixed(2)}:1`);
    }
});
