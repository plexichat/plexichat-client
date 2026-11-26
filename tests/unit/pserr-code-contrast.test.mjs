/**
 * Formula-error code pill contrast regression.
 *
 * `.pserr-code` is the status pill the PlexiSum formula error explainer renders
 * for each error code (src/js/suite/apps/plexisum/formula-engine/error-explain.js,
 * `renderErrorTooltip`): a 0.8rem (12.8px) mono label on a solid --danger fill.
 * It used to paint that label with literal `#fff`. Computed from the live
 * tokens in variables.css (OKLCH -> linear sRGB -> WCAG luminance):
 *
 *   white on --danger (dark themes) = ~3.43:1 — below AA's 4.5:1 for the code
 *
 * The fix switches the ink to --bg-primary, the theme-aware page ink already
 * used by .btn-danger / .owner-badge on the same semantic fill. It is
 * near-black on the light --danger fill of the dark themes and near-white on
 * the darkened light-theme fill, clearing AA in every theme (4.66-6.09:1)
 * while the fill stays untouched. A constant black would fail the light theme
 * (~3.19:1), so the themed token is required.
 *
 * Ratios are computed from variables.css, not hard-coded, so future token
 * drift fails here. Static CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fixesCss = readFileSync(new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url), 'utf8');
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
const white = { L: 1, C: 0, h: 0 }; // the `white` / `#fff` keyword
const black = { L: 0, C: 0, h: 0 }; // constant black — the wrong fix for the light theme
const selector = '.pserr-code';

/** Declaration block for an exact selector (comments stripped). */
function blockFor(css, want) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${want}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${want}`);
}

test('white error-code labels failed AA on the dark-theme danger fill', () => {
    for (const theme of themes.filter((t) => t !== 'light')) {
        const fill = parseOklch(resolveToken(theme, '--danger'));
        const before = contrast(white, fill);
        assert.ok(before < 4.5, `expected old white label to fail AA in ${theme ?? 'root'}: ${before.toFixed(2)}:1`);
    }
    assert.doesNotMatch(blockFor(fixesCss, selector), /color:\s*(?:#fff|#ffffff|white)\s*;/);
});

test('the error-code pill uses theme-aware ink and keeps its danger fill', () => {
    const block = blockFor(fixesCss, selector);
    assert.match(block, /color:\s*var\(--bg-primary\)\s*;/, `${selector} must use --bg-primary`);
    assert.match(block, /background:\s*var\(--danger/, `${selector} must keep its --danger fill`);
});

test('page ink clears AA on the danger fill in every theme', () => {
    for (const theme of themes) {
        const ink = parseOklch(resolveToken(theme, '--bg-primary'));
        const fill = parseOklch(resolveToken(theme, '--danger'));
        const after = contrast(ink, fill);
        assert.ok(after >= 4.5, `error-code contrast failed AA in ${theme ?? 'root'}: ${after.toFixed(2)}:1`);
    }
});

test('a constant black would fail the light theme, so the themed token is required', () => {
    const fill = parseOklch(resolveToken('light', '--danger'));
    assert.ok(contrast(black, fill) < 4.5, 'black label should fail AA on the light-theme danger fill');
});
