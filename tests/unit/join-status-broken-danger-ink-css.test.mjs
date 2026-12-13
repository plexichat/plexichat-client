/**
 * Join-panel broken state danger ink contrast regression.
 *
 * `.Join-status.broken` painted its label with the bare red literal
 * `#f04747` on a 15% red wash (`rgb(240, 71, 71, 0.15)`), the same
 * hardcoded-ink pattern the pending state was fixed for (#faa61a ->
 * --warning). The pill sits in a Join item inside `.modal-content`, which
 * paints `--bg-elevated` (fallback `--bg-tertiary`); the item's own
 * background token is undeclared, so the wash composites over the modal
 * surface. On that pair the old ink fell below WCAG AA in most themes
 * (root ~4.31:1, light ~3.04:1, nord ~2.44:1 over `--bg-elevated`).
 *
 * The fix inks the label with `--danger-hover`, the stronger danger tone
 * every theme declares; it clears AA on this wash over both modal
 * surfaces in every theme. Ratios are computed from the live tokens in
 * variables.css (OKLCH -> sRGB mix -> linear sRGB -> WCAG luminance),
 * not hard-coded, so future token drift fails here. Scalar CSS/JS-token
 * + numeric assertions only -- no DOM, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const joinCss = read('../../src/css/join.css');
const joinJs = read('../../src/js/join.js');
const modalsCss = read('../../src/css/components/modals.css');
const variablesCss = read('../../src/css/base/variables.css');

/** Declaration body of the first `selector { ... }` rule (brace-balanced, comments stripped). */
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
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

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

function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.2914855480 * b;
    return [
        4.0767416621 * l ** 3 - 3.3077115913 * m ** 3 + 0.2309699292 * s ** 3,
        -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 - 0.3413193965 * s ** 3,
        -0.0041960863 * l ** 3 - 0.7034186145 * m ** 3 + 1.7076147010 * s ** 3,
    ];
}

function linearToSrgb(lin) {
    return lin.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
}
function srgbToLinear(srgb) {
    return srgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}
function hexToLinearRgb(hex) {
    const value = hex.replace('#', '');
    assert.match(value, /^[0-9a-f]{6}$/i, `unsupported hex color: ${hex}`);
    return srgbToLinear([0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255));
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}

/** The broken pill wash: `rgb(240, 71, 71, 0.15)` over an opaque flat surface. */
const WASH_SRGB = [240 / 255, 71 / 255, 71 / 255];
function washLin(theme, surface) {
    const base = linearToSrgb(tokenLin(theme, surface));
    const mixed = WASH_SRGB.map((v, i) => v * 0.15 + base[i] * 0.85);
    return srgbToLinear(mixed);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
// The pill's host stack: .modal-content paints --bg-elevated, with
// --bg-tertiary as its declared fallback.
const SURFACES = ['--bg-elevated', '--bg-tertiary'];

test('the broken join status is emitted by the app JS (non-vacuity)', () => {
    assert.match(
        joinJs,
        /JOIN_KNOWN_STATUSES\s*=\s*\[[^\]]*['"]broken['"]/,
        'broken must be an admitted Join status',
    );
    assert.match(
        joinJs,
        /Join-status \$\{state\}/,
        'joinStatusClass must emit the .Join-status.<state> modifier',
    );
});

test('.Join-status.broken ink comes from the --danger-hover token, wash unchanged', () => {
    const rule = blockFor(joinCss, '.Join-status.broken');
    assert.match(rule, /background:\s*rgb\(240,\s*71,\s*71,\s*0\.15\)\s*;/,
        'the 15% red wash itself is untouched');
    const color = rule.match(/^\s*color:\s*([^;]+);/m);
    assert.ok(color, 'broken rule must set an explicit text colour');
    assert.equal(color[1].trim(), 'var(--danger-hover)', 'no bare red literal for broken ink');
    assert.doesNotMatch(rule, /#f04747/i, 'the old hardcoded #f04747 ink is gone');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the pill sits on the modal surface (non-vacuity for the contrast pair)', () => {
    const modal = blockFor(modalsCss, '.modal-content');
    assert.match(modal, /background:\s*var\(--bg-elevated,\s*var\(--bg-tertiary\)\)\s*;/,
        '.modal-content paints --bg-elevated with --bg-tertiary fallback');
});

test('the old #f04747 ink fell below AA on the wash over the modal surface (non-vacuity)', () => {
    const oldInk = hexToLinearRgb('#f04747');
    for (const theme of [null, 'light', 'nord']) {
        for (const surface of SURFACES) {
            const ratio = contrastLin(oldInk, washLin(theme, surface));
            assert.ok(ratio < 4.5,
                `expected old #f04747 ink to fail AA on ${theme ?? 'root'} ${surface} wash, got ${ratio.toFixed(2)}:1`);
        }
    }
});

test('--danger-hover ink clears AA on the wash over both modal surfaces in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, washLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --danger-hover on wash over ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});
