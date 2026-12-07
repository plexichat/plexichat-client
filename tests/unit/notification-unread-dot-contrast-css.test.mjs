/**
 * Notification unread-dot contrast in the light theme.
 *
 * `.notification-item.unread::after` is the 6px dot that marks an unread row.
 * It painted `background: var(--accent)` in every theme. `--accent` is the
 * bright accent fill meant for dark surfaces; in the light theme it is a pale
 * teal on an almost-white row (~1.7:1, and ~1.5:1 once the row's hover fill is
 * applied), below WCAG 1.4.11's 3:1 for non-text UI indicators, so the dot all
 * but disappeared. `--accent-ink` aliases `--accent` in the dark themes and is
 * deepened for light surfaces; the marker now uses it.
 *
 * The ratios below are computed from the token values in variables.css (the
 * light `--accent-ink` is a color-mix with black, interpolated in OKLCH), not
 * hard-coded, so token drift that breaks the marker fails this test.
 *
 * Scalar CSS-text assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const headerCss = readFileSync(
    new URL('../../src/css/layout/header.css', import.meta.url),
    'utf8',
);
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** Raw declaration value of a token in the default :root palette. */
function token(name) {
    const m = variablesCss.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `missing token: ${name}`);
    return m[1].trim();
}

/** Raw declaration value of a token in a named theme block (falls back to :root). */
function themeToken(theme, name) {
    const block = variablesCss.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`));
    assert.ok(block, `missing theme block: ${theme}`);
    const m = block[1].match(new RegExp(`${name}:\\s*([^;]+);`));
    return m ? m[1].trim() : token(name);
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

/** WCAG relative luminance of an OKLCH colour (linear RGB, no gamma). */
function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Declaration block for `.notification-item.unread::after` (comments stripped). */
function dotBlock() {
    const plain = headerCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf('.notification-item.unread::after {');
    assert.notEqual(start, -1, 'missing .notification-item.unread::after rule');
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, 'unbalanced unread-dot block');
    return plain.slice(open + 1, close);
}

/** Interpolate an OKLCH colour towards black by `percent` (0..1), as color-mix(in oklch, c, black p) does. */
function mixWithBlack(colour, percent) {
    return {
        L: colour.L * (1 - percent),
        C: colour.C * (1 - percent),
        h: colour.h,
    };
}

const accent = parseOklch(token('--accent'));
const lightBgHover = parseOklch(themeToken('light', '--bg-hover'));
const lightBgElevated = parseOklch(themeToken('light', '--bg-elevated'));
const lightAccentInkDecl = themeToken('light', '--accent-ink');
const blackMix = lightAccentInkDecl.match(
    /color-mix\(\s*in oklch\s*,\s*var\(--accent\)\s*,\s*black\s+([\d.]+)%\s*\)/,
);
assert.ok(blackMix, `unsupported light --accent-ink: ${lightAccentInkDecl}`);
const lightAccentInk = mixWithBlack(accent, Number(blackMix[1]) / 100);

test('unread dot uses the ink accent, not the bright accent fill', () => {
    const block = dotBlock();
    assert.match(block, /background:\s*var\(--accent-ink\)\s*;/);
    assert.doesNotMatch(block, /background:\s*var\(--accent\)\s*;/);
});

test('dark themes keep the dot colour unchanged (accent-ink aliases accent)', () => {
    assert.equal(token('--accent-ink'), 'var(--accent)');
});

test('light theme deepens accent-ink for light surfaces', () => {
    assert.match(lightAccentInkDecl, /color-mix\(/);
    assert.ok(
        lightAccentInk.L < accent.L,
        `light accent-ink must be darker than accent (${lightAccentInk.L} < ${accent.L})`,
    );
});

test('the previous accent dot failed 3:1 against the light hover surface', () => {
    const before = contrast(accent, lightBgHover);
    assert.ok(before < 3, `expected the old dot to fail 3:1, got ${before.toFixed(2)}:1`);
});

test('the ink dot clears 3:1 on the light hover surface', () => {
    const after = contrast(lightAccentInk, lightBgHover);
    assert.ok(after >= 3, `unread dot must meet 3:1 on hover, got ${after.toFixed(2)}:1`);
});

test('the ink dot clears 3:1 on the light elevated surface', () => {
    const after = contrast(lightAccentInk, lightBgElevated);
    assert.ok(after >= 3, `unread dot must meet 3:1 on the row surface, got ${after.toFixed(2)}:1`);
});
