/**
 * Capability-error notice danger ink contrast regression.
 *
 * `.capability-error` painted its text with the bare pale-pink literal
 * `#ff9b9b` on a 12% red wash (`rgb(255, 85, 85, 0.12)`). The notice
 * renders inside `.artifacts-pane`, which paints `--bg-tertiary`; on
 * that pair the old ink measured ~1.45:1 in the light theme (pale pink
 * on a near-white surface), so a capability failure read as blank text.
 * This is the same hardcoded-ink pattern the Join broken pill was
 * fixed for (#f04747 -> --danger-hover).
 *
 * The fix inks the notice with `--danger-hover`, the stronger danger
 * tone every theme declares; it clears AA on this wash over
 * `--bg-tertiary` in every theme. Ratios are computed from the live
 * tokens in variables.css (OKLCH -> sRGB mix -> linear sRGB -> WCAG
 * luminance), not hard-coded, so future token drift fails here.
 * Scalar CSS/JS-token + numeric assertions only -- no DOM, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const artifactsCss = read('../../src/css/features/artifacts.css');
const artifactsJs = read('../../src/js/artifacts.js');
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

/** The capability-error wash: `rgb(255, 85, 85, 0.12)` over an opaque flat surface. */
const WASH_SRGB = [255 / 255, 85 / 255, 85 / 255];
function washLin(theme, surface) {
    const base = linearToSrgb(tokenLin(theme, surface));
    const mixed = WASH_SRGB.map((v, i) => v * 0.12 + base[i] * 0.88);
    return srgbToLinear(mixed);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
// The notice's host surface: .artifacts-pane paints --bg-tertiary.
const SURFACE = '--bg-tertiary';

test('the capability-error notice is emitted by the app JS (non-vacuity)', () => {
    assert.match(artifactsJs, /kind:\s*["']error["']/, 'an error-kind capability notice must exist');
    assert.match(
        artifactsJs,
        /capability-notice capability-\$\{n\.kind\}/,
        'renderCapabilityNotices must emit the .capability-<kind> modifier',
    );
});

test('the notice sits on the artifacts pane surface (non-vacuity for the contrast pair)', () => {
    const pane = blockFor(artifactsCss, '.artifacts-pane');
    assert.match(pane, /background:\s*var\(--bg-tertiary\)\s*;/, 'the pane must paint --bg-tertiary');
});

test('.capability-error ink comes from the --danger-hover token, wash unchanged', () => {
    const rule = blockFor(artifactsCss, '.capability-error');
    assert.match(rule, /background:\s*rgb\(255,\s*85,\s*85,\s*0\.12\)\s*;/,
        'the 12% red wash itself is untouched');
    const color = rule.match(/^\s*color:\s*([^;]+);/m);
    assert.ok(color, 'capability-error rule must set an explicit text colour');
    assert.equal(color[1].trim(), 'var(--danger-hover)', 'no bare pink literal for error ink');
    assert.doesNotMatch(rule, /#ff9b9b/i, 'the old hardcoded #ff9b9b ink is gone');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old #ff9b9b ink failed AA in the light theme (non-vacuity for the fix)', () => {
    const oldInk = hexToLinearRgb('#ff9b9b');
    const ratio = contrastLin(oldInk, washLin('light', SURFACE));
    assert.ok(ratio < 4.5, `old ink should fail AA in light theme, got ${ratio.toFixed(2)}:1`);
});

test('--danger-hover on the capability-error wash clears AA over --bg-tertiary in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        const ratio = contrastLin(ink, washLin(theme, SURFACE));
        assert.ok(
            ratio >= 4.5,
            `${theme ?? 'root'}: --danger-hover on --bg-tertiary wash = ${ratio.toFixed(2)}:1, expected >= 4.5:1`,
        );
    }
});
