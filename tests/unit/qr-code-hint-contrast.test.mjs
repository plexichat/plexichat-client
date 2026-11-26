/**
 * QR invite-hint contrast regression (dark theme).
 *
 * `.qr-code-hint` is 12px hint copy rendered inside the server-invite QR
 * modal on the dark surfaces (--bg-primary / --bg-secondary / --bg-elevated).
 * It was pinned to a literal `#666`, which lands at only 3.2-3.6:1 on those
 * surfaces -- below WCAG AA 4.5:1 for normal-size text. The twin rule in
 * friends.css already reads --text-muted, so align channels.css with it.
 * --text-muted (oklch 68%) clears 6.4-7.1:1 on the same backgrounds.
 *
 * Scalar CSS-text/token + numeric contrast assertions only. No DOM is built
 * and there is no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const channels = readFileSync(
    new URL('../../src/css/features/channels.css', import.meta.url),
    'utf8',
);
const variables = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

function ruleBody(css, selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} rule not found`);
    const open = css.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unterminated rule: ${selector}`);
}

// OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices).
function oklchToLinear(L, C, hDeg) {
    const h = (hDeg * Math.PI) / 180;
    const a = C * Math.cos(h);
    const b = C * Math.sin(h);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
}
function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function hexToLinear(hex) {
    let digits = hex.slice(1);
    if (digits.length === 3) digits = digits.split('').map((d) => d + d).join('');
    const n = parseInt(digits, 16);
    return [
        srgbToLinear((n >> 16 & 255) / 255),
        srgbToLinear((n >> 8 & 255) / 255),
        srgbToLinear((n & 255) / 255),
    ];
}
function luminance(lin) {
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    const hi = Math.max(la, lb);
    const lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
}

const DARK_SURFACES = [
    ['--bg-primary', [0.11, 0.005, 240]],
    ['--bg-secondary', [0.15, 0.005, 240]],
    ['--bg-elevated', [0.19, 0.005, 240]],
];

test('.qr-code-hint consumes the contrast token, not a hardcoded dim grey', () => {
    const body = ruleBody(channels, '.qr-code-hint {');
    assert.match(body, /color:\s*var\(--text-muted\)\s*;/);
    assert.doesNotMatch(body, /color:\s*#666\b/);
});

test('--text-muted is defined at the AA-passing lightness in the dark tokens', () => {
    assert.match(variables, /--text-muted:\s*oklch\(68%\s+0\s+0deg\)\s*;/);
});

test('the old literal #666 failed AA on every dark surface (bug is real)', () => {
    const hint = hexToLinear('#666');
    for (const [name, params] of DARK_SURFACES) {
        const ratio = contrast(hint, oklchToLinear(...params));
        assert.ok(ratio < 4.5, `#666 on ${name} was ${ratio.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('--text-muted clears AA on every surface the hint renders on', () => {
    const muted = oklchToLinear(0.68, 0, 0);
    for (const [name, params] of DARK_SURFACES) {
        const ratio = contrast(muted, oklchToLinear(...params));
        assert.ok(ratio >= 4.5, `--text-muted on ${name} was ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
