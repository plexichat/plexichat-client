/**
 * Snippet-delete danger ink contrast regression.
 *
 * `.snippet-item-actions .snippet-delete` (the "×" trash-only control
 * snippets.js renders beside Insert/Edit) inked its glyph with
 * `var(--danger-color, #dc2626)`. No theme declares `--danger-color`,
 * so the ink was always the hardcoded `#dc2626` fallback -- which
 * falls below WCAG AA's 4.5:1 on the dialog's flat surfaces in most
 * themes (~2.99:1 on --bg-hover in the root palette, ~1.54:1 on
 * --bg-elevated in nord). The adjacent `.icon-btn.danger` and
 * `.delete-emoji-btn` glyphs already moved to `--danger-hover` for
 * the same class of failure; this one never picked it up.
 *
 * The fix inks the glyph with `--danger-hover` at rest. The button
 * also carries `.icon-btn`, whose `:hover` paints a `--bg-hover`
 * flat wash under it (this rule, imported later at equal
 * specificity, keeps the ink), so the ink must clear AA on the flat
 * surfaces too -- `--danger-hover` clears 4.5:1 on every flat
 * surface in every theme.
 *
 * Ratios are computed from the live tokens in variables.css
 * (OKLCH -> linear sRGB -> WCAG luminance), not hard-coded, so
 * future token drift fails here. Scalar assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const snippetsCss = read('../../src/css/features/snippets.css');
const variablesCss = read('../../src/css/base/variables.css');
const snippetsJs = read('../../src/js/features/snippets.js');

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
    const readToken = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = readToken(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = readToken(inner[1]);
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.2914855480 * b;
    return [
        4.0767416621 * l ** 3 - 3.3077115913 * m ** 3 + 0.2309699292 * s ** 3,
        -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 + 0.3413193965 * s ** 3,
        -0.0041960863 * l ** 3 + 2.6097574011 * m ** 3 + 1.7076147010 * s ** 3,
    ];
}

function srgbToLinear(srgb) {
    return srgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}
function hexLin(hex) {
    const rgb = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
    return srgbToLinear(rgb);
}

/** Declaration body of the first `selector { ... }` rule (brace-balanced). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const at = plain.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for: ${selector}`);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];

test('snippet delete is live as a small danger icon button', () => {
    assert.match(snippetsJs, /'icon-btn snippet-delete'/,
        'snippets.js renders the delete control with the snippet-delete class');
    assert.match(snippetsJs, /button\.textContent = action === 'delete' \? '×' : label;/,
        'the delete control is the trash-only "×" glyph');
    assert.match(snippetsJs, /Delete snippet /,
        'the delete control carries a Delete snippet aria-label');
});

test('snippet-delete ink uses --danger-hover, not the undefined --danger-color fallback', () => {
    const block = blockFor(snippetsCss, '.snippet-item-actions .snippet-delete');
    assert.match(block, /color:\s*var\(--danger-hover\)\s*;/,
        'glyph ink is the stronger danger-hover tone');
    assert.doesNotMatch(block, /--danger-color/,
        'no rule may reference the undeclared --danger-color token');
    assert.doesNotMatch(block, /#dc2626/,
        'no rule may fall back to the hardcoded #dc2626 ink');
    assert.doesNotMatch(variablesCss, /--danger-color\s*:/,
        '--danger-color is declared in no theme, so the old fallback always applied');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old #dc2626 ink fell below AA on flat dialog surfaces (non-vacuity)', () => {
    const fallback = hexLin('dc2626');
    const onRootHover = contrastLin(fallback, tokenLin(null, '--bg-hover'));
    assert.ok(onRootHover < 4.5,
        `expected old #dc2626 ink to fail AA on root --bg-hover, got ${onRootHover.toFixed(2)}:1`);
    const onNordElevated = contrastLin(fallback, tokenLin('nord', '--bg-elevated'));
    assert.ok(onNordElevated < 4.5,
        `expected old #dc2626 ink to fail AA on nord --bg-elevated, got ${onNordElevated.toFixed(2)}:1`);
});

test('--danger-hover ink clears AA on every flat surface in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, tokenLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --danger-hover on ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});
