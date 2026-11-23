/**
 * Notification badge contrast regression (dark theme).
 *
 * `.notification-badge` is an 11px bold count chip on a --error fill. It used
 * to paint that count with literal `white`. On the dark-theme --error fill
 * (oklch(66% 0.21 25deg)) white lands at ~3.43:1 — below WCAG AA's 4.5:1 for
 * small text. The design system's label-on-fill token (--color-primary-
 * contrast, black) clears AA at ~6.12:1 and is already what the sibling
 * unread-count badge uses for the same job.
 *
 * The ratios below are computed from the token values in variables.css, not
 * hard-coded, so a future token drift that breaks AA fails this test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const badgesCss = readFileSync(new URL('../../src/css/components/badges.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** Read a token's raw declaration value from the dark :root palette. */
function token(name) {
    const m = variablesCss.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `missing token: ${name}`);
    return m[1].trim();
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

const errorFill = parseOklch(token('--error'));
const labelInk = parseOklch(token('--color-primary-contrast'));
const white = { L: 1, C: 0, h: 0 }; // #fff / the `white` keyword

/** Declaration block for the notification-badge selector (comments stripped). */
function badgeBlock() {
    const plain = badgesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf('.notification-badge {');
    assert.notEqual(start, -1, 'missing .notification-badge rule');
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    return plain.slice(open + 1, close);
}

test('white-on-error count failed AA, so the badge no longer uses literal white', () => {
    const before = contrast(white, errorFill);
    assert.ok(before < 4.5, `expected the old white count to fail AA, got ${before.toFixed(2)}:1`);
    assert.doesNotMatch(badgeBlock(), /color:\s*white\s*;/);
});

test('notification badge uses the design-system label-on-fill ink', () => {
    assert.match(badgeBlock(), /color:\s*var\(--color-primary-contrast\)\s*;/);
});

test('label-on-fill ink clears AA on the dark-theme error fill', () => {
    const after = contrast(labelInk, errorFill);
    assert.ok(after >= 4.5, `badge count contrast must meet AA, got ${after.toFixed(2)}:1`);
});
