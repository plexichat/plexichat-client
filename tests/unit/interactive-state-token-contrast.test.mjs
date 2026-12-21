/**
 * Interactive-state token contrast.
 *
 * States are painted through shared tokens, so retuning one token can push a
 * whole state below WCAG AA without touching any component rule: hover and
 * active are alpha tints composited on whatever surface the row sits on, the
 * focus ring is an alias chain that flips in the light theme, and disabled
 * controls used to fade the element itself with `opacity`.
 *
 * This computes the WCAG 2.x ratio from the live custom properties in
 * base/variables.css (OKLCH -> linear sRGB -> WCAG luminance, with alpha
 * compositing for the surface tints) for every theme block, and pins the two
 * floors: 4.5:1 for normal text and 3:1 for the focus-ring boundary.
 *
 * Pairs audited (the documented consumers):
 *   default     --text-primary/-secondary/-muted on every opaque surface
 *   hover       ink on --surface-hover composited over the row surface
 *   active      ink on --surface-active composited over the row surface
 *   focus       --ring against every surface (UI boundary)
 *   disabled    --text-disabled on --surface-disabled (.btn:disabled) and
 *               --text-secondary on --bg-tertiary (disabled form fields)
 *   error       --error on every opaque surface
 *   placeholder --text-muted on --bg-primary (the form input surface)
 *
 * Reads stylesheets as text only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = new URL('../../src/css/', import.meta.url);
const variablesCss = readFileSync(new URL('base/variables.css', CSS), 'utf8');
const buttonsCss = readFileSync(new URL('components/buttons.css', CSS), 'utf8');

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];
const AA_TEXT = 4.5;
const AA_UI = 3;
const label = (theme) => theme ?? 'root';

/** CSS text of one theme block (the whole palette for the root). */
function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

function readToken(theme, name) {
    for (const section of [themeSection(theme), themeSection(null)]) {
        const match = section.match(new RegExp(`${name}:\\s*([^;]+);`));
        if (match) return match[1].trim();
    }
    return null;
}

/** Resolve a token through var() aliases in one theme, falling back to root. */
function resolveToken(theme, name) {
    let value = readToken(theme, name);
    const seen = new Set();
    while (value && value.startsWith('var(')) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        const alias = inner[1].trim();
        assert.ok(!seen.has(alias), `cyclic token alias at ${alias}`);
        seen.add(alias);
        value = readToken(theme, alias);
    }
    assert.ok(value, `missing token in ${label(theme)}: ${name}`);
    return value;
}

/** Parse `oklch(L% C hdeg)` into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const match = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(match, `unsupported OKLCH value: ${value}`);
    return { L: Number(match[1]) / 100, C: Number(match[2]), h: Number(match[3]) };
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

function linearToSrgb(channel) {
    const c = Math.max(0, Math.min(1, channel));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

function srgbToLinear(channel) {
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(linearRgb) {
    return 0.2126 * linearRgb[0] + 0.7152 * linearRgb[1] + 0.0722 * linearRgb[2];
}

function contrastLin(first, second) {
    const a = luminance(first);
    const b = luminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Linear sRGB of a colour token. `color-mix(in oklch, var(--x), black N%)`
 * is the light theme's accent-ink recipe: mixing with black in OKLCH scales
 * L and C by the remaining share and keeps the hue.
 */
function colorToLinearRgb(theme, name) {
    const value = resolveToken(theme, name);
    const mix = value.match(/color-mix\(\s*in oklch,\s*var\((--[^)]+)\),\s*black\s+([\d.]+)%\s*\)/);
    if (mix) {
        const base = parseOklch(resolveToken(theme, mix[1]));
        const keep = 1 - Number(mix[2]) / 100;
        return oklchToLinearRgb({ L: base.L * keep, C: base.C * keep, h: base.h });
    }
    return oklchToLinearRgb(parseOklch(value));
}

/** Linear sRGB of an alpha tint token composited over an opaque surface token. */
function tintToLinearRgb(theme, tint, surface) {
    const value = resolveToken(theme, tint);
    const match = value.match(/rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)/);
    assert.ok(match, `unsupported tint value: ${value}`);
    const alpha = Number(match[4]);
    const overlay = [Number(match[1]) / 255, Number(match[2]) / 255, Number(match[3]) / 255];
    const base = colorToLinearRgb(theme, surface).map(linearToSrgb);
    return overlay.map((channel, i) => srgbToLinear(channel * alpha + base[i] * (1 - alpha)));
}

function ratio(theme, ink, surface) {
    return contrastLin(colorToLinearRgb(theme, ink), colorToLinearRgb(theme, surface));
}

function ratioOver(theme, ink, tint, surface) {
    return contrastLin(colorToLinearRgb(theme, ink), tintToLinearRgb(theme, tint, surface));
}

/** Ratio of ink alpha-composited over a surface (the old opacity treatment). */
function fadedRatio(theme, ink, surface, alpha) {
    const surfaceLin = colorToLinearRgb(theme, surface);
    const surfaceSrgb = surfaceLin.map(linearToSrgb);
    const inkSrgb = colorToLinearRgb(theme, ink).map(linearToSrgb);
    const mixed = inkSrgb.map((channel, i) => srgbToLinear(channel * alpha + surfaceSrgb[i] * (1 - alpha)));
    return contrastLin(mixed, surfaceLin);
}

test('default, muted and placeholder ink clear AA on every surface', () => {
    for (const theme of THEMES) {
        for (const surface of SURFACES) {
            for (const ink of ['--text-primary', '--text-secondary', '--text-muted']) {
                const value = ratio(theme, ink, surface);
                assert.ok(value >= AA_TEXT,
                    `${label(theme)} ${ink} on ${surface} is ${value.toFixed(2)}:1 (need >= ${AA_TEXT})`);
            }
        }
    }
});

test('error text clears AA on every surface', () => {
    for (const theme of THEMES) {
        for (const surface of SURFACES) {
            const value = ratio(theme, '--error', surface);
            assert.ok(value >= AA_TEXT,
                `${label(theme)} --error on ${surface} is ${value.toFixed(2)}:1 (need >= ${AA_TEXT})`);
        }
    }
});

test('hover and active tints keep their paired ink above AA', () => {
    for (const theme of THEMES) {
        for (const base of ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated']) {
            for (const ink of ['--text-primary', '--text-secondary']) {
                for (const tint of ['--surface-hover', '--surface-active']) {
                    const value = ratioOver(theme, ink, tint, base);
                    assert.ok(value >= AA_TEXT,
                        `${label(theme)} ${ink} on ${tint} over ${base} is ${value.toFixed(2)}:1 (need >= ${AA_TEXT})`);
                }
            }
        }
        // Message rows reveal their muted timestamp on the hover tint.
        const muted = ratioOver(theme, '--text-muted', '--surface-hover', '--bg-secondary');
        assert.ok(muted >= AA_TEXT,
            `${label(theme)} --text-muted on --surface-hover over --bg-secondary is ${muted.toFixed(2)}:1`);
    }
});

test('the focus ring clears the 3:1 UI boundary minimum on every surface', () => {
    for (const theme of THEMES) {
        for (const surface of SURFACES) {
            const value = ratio(theme, '--ring', surface);
            assert.ok(value >= AA_UI,
                `${label(theme)} --ring on ${surface} is ${value.toFixed(2)}:1 (need >= ${AA_UI})`);
        }
    }
});

test('disabled controls keep readable ink instead of fading the element', () => {
    const rule = /\.btn:disabled\s*\{([^}]*)\}/.exec(buttonsCss);
    assert.ok(rule, 'expected a top-level .btn:disabled rule in components/buttons.css');
    const body = rule[1];
    assert.doesNotMatch(body, /opacity\s*:/,
        'opacity attenuation composites the disabled label below AA; use the state tokens');
    assert.match(body, /background:\s*var\(--surface-disabled/,
        'disabled surface must come from --surface-disabled');
    assert.match(body, /color:\s*var\(--text-disabled/,
        'disabled ink must come from --text-disabled');
    assert.match(body, /outline:\s*1px dashed var\(--border-strong\)/,
        'the dashed non-colour cue must survive');

    for (const theme of THEMES) {
        const button = ratio(theme, '--text-disabled', '--surface-disabled');
        assert.ok(button >= AA_TEXT,
            `${label(theme)} disabled button ink is ${button.toFixed(2)}:1 (need >= ${AA_TEXT})`);
        const field = ratio(theme, '--text-secondary', '--bg-tertiary');
        assert.ok(field >= AA_TEXT,
            `${label(theme)} disabled field ink is ${field.toFixed(2)}:1 (need >= ${AA_TEXT})`);
    }
});

test('the audited fix is not vacuous: the old opacity fade failed AA', () => {
    for (const theme of THEMES) {
        const before = fadedRatio(theme, '--text-secondary', '--bg-secondary', 0.6);
        assert.ok(before < AA_TEXT,
            `${label(theme)}: the old 0.6 fade was ${before.toFixed(2)}:1, so this audit would be vacuous`);
    }
});
