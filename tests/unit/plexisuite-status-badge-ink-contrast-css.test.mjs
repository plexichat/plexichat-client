/**
 * PlexiSuite status-badge ink contrast regression (light theme).
 *
 * `.plexisuite-status-badge` is the shared status pill mounted by
 * workspace-header.js (`badge.tone`), domain-items.js (`status.key` for the
 * Indexed / Indexing / Formulas / Calculating chips, and `statusTone()` for
 * artifact statuses). Its success / warning / danger (and indexed / building)
 * states painted their labels with bare bright hex inks -- #34d399, #f59e0b,
 * #f87171 -- over a 12% tint of the same hue. Computed from the live tokens in
 * variables.css (OKLCH -> linear sRGB -> alpha composite -> WCAG luminance),
 * those inks land at 1.77-2.46:1 on the light-theme surface, far below AA's
 * 4.5:1 for the 12px bold label.
 *
 * The fix binds every tone to the existing theme-aware semantic tokens for
 * both the ink and the wash. Dark themes keep the bright inks; the light theme
 * deepens them so the labels clear AA (4.72-5.40:1). Markup, radius, weight,
 * spacing and the state set are untouched.
 *
 * Scalar CSS-token + numeric contrast assertions only -- no DOM, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const LAUNCHER = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url), 'utf8',
);
const VARS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8',
);
const JS_HEADER = readFileSync(
    new URL('../../src/js/suite/shared/workspace-header.js', import.meta.url), 'utf8',
);
const JS_ITEMS = readFileSync(
    new URL('../../src/js/suite/launcher/domain-items.js', import.meta.url), 'utf8',
);

/** Declaration body of every exact `selector { ... }` rule (comments gone). */
function bodiesFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const bodies = [];
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (selectors.includes(selector.trim())) bodies.push(m[2]);
    }
    return bodies;
}

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** The light-theme value of a semantic token. */
function lightToken(name) {
    const start = VARS.indexOf('[data-theme="light"]');
    assert.notEqual(start, -1, 'missing light theme block');
    const next = VARS.indexOf('\n[data-theme=', start + 2);
    const block = next > 0 ? VARS.slice(start, next) : VARS.slice(start);
    const m = block.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `missing light theme token: ${name}`);
    return m[1].trim();
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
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
function linearToSrgb(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}
function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Contrast of an ink over its N% tint composited on the white light surface. */
function washContrast(ink, alpha = 0.12) {
    const inkSrgb = oklchToLinearRgb(ink).map(linearToSrgb);
    const wash = inkSrgb.map((v) => v * alpha + 1 * (1 - alpha)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), wash);
}

const BARE_INKS = ['#34d399', '#f59e0b', '#f87171'];
const STATES = [
    ['.plexisuite-status-badge.is-success', '--success'],
    ['.plexisuite-status-badge.is-warning', '--warning'],
    ['.plexisuite-status-badge.is-danger', '--danger-hover'],
    ['.plexisuite-status-badge.is-indexed', '--success'],
    ['.plexisuite-status-badge.is-calculated', '--success'],
    ['.plexisuite-status-badge.is-building', '--warning'],
];

test('status-badge tones are really painted by the live JS with text labels', () => {
    assert.match(JS_HEADER, /plexisuite-status-badge is-\$\{badge\.tone \|\| 'muted'\}/,
        'workspace header mounts a tone badge');
    assert.match(JS_ITEMS, /plexisuite-status-badge is-\$\{status\.key\}/,
        'index/calculation chips mount a tone badge');
    assert.match(JS_ITEMS, /plexisuite-status-badge is-\$\{statusTone\(item\.status\)\}/,
        'artifact status mounts a tone badge');
    assert.match(LAUNCHER, /\.plexisuite-status-badge\s*\{/, 'the shared badge rule exists');
});

test('bare bright hex inks failed AA on the light-tinted wash', () => {
    for (const hex of BARE_INKS) {
        const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
        const lin = rgb.map(srgbToLinear);
        const wash = rgb.map((v) => v * 0.12 + 1 * (1 - 0.12)).map(srgbToLinear);
        const ratio = contrastLin(lin, wash);
        assert.ok(ratio < 4.5, `${hex} old ink was ${ratio.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('every status-badge tone uses themed ink and a themed wash', () => {
    for (const [selector, token] of STATES) {
        const bodies = bodiesFor(LAUNCHER, selector);
        assert.ok(bodies.length >= 1, `missing CSS rule: ${selector}`);
        // First body is the normal-theme rule; a later forced-colors block
        // intentionally remaps the ink to a system colour.
        const body = bodies[0];
        assert.match(body, new RegExp(`color:\\s*var\\(${token}\\)\\s*;`),
            `${selector} must use ${token} ink`);
        assert.match(body, new RegExp(`background:\\s*color-mix\\(in srgb,\\s*var\\(${token}\\)\\s+12%,\\s*transparent\\)\\s*;`),
            `${selector} must use a themed ${token} wash`);
        assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/,
            `${selector} must not paint a literal ink or wash`);
    }
});

test('themed light-theme inks clear AA on their own wash', () => {
    for (const [, token] of STATES) {
        const ratio = washContrast(parseOklch(lightToken(token)));
        assert.ok(ratio >= 4.5, `${token} light ink was ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
