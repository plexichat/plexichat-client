/**
 * Toolbar/overlay state ink contrast regression.
 *
 * `.plexiscript-tb-btn:hover`, `.plexiscript-completion-item:hover/.active`
 * and `.whiteboard-tool-btn.active` all tint a dark surface with a low-alpha
 * indigo wash. They used to paint their label with --color-primary-contrast,
 * the fixed black label-on-fill ink. That ink is only correct on bright
 * accent fills; on these dark/indigo-tinted surfaces it lands around
 * 1.0-2.4:1, far below WCAG AA's 4.5:1 for small text.
 *
 * The state rules now use --text-primary, the theme-aware foreground: near
 * white on the dark themes and near black on the light theme, so each state
 * clears AA against its own surface. The ratios below are computed from the
 * token values in variables.css rather than hard-coded, so token drift that
 * breaks AA fails this test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plexiscriptCss = readFileSync(new URL('../../src/css/features/plexiscript.css', import.meta.url), 'utf8');
const whiteboardCss = readFileSync(new URL('../../src/css/features/whiteboard.css', import.meta.url), 'utf8');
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

/** Declaration block for a selector (comments stripped), or null if absent. */
function ruleBlock(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf(`${selector} {`);
    if (start === -1) return null;
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    return plain.slice(open + 1, close);
}

const stateRules = [
    { name: '.plexiscript-tb-btn:hover', css: plexiscriptCss },
    { name: '.plexiscript-completion-item.active', css: plexiscriptCss },
    { name: '.whiteboard-tool-btn.active', css: whiteboardCss },
];

for (const { name, css } of stateRules) {
    test(`${name} uses theme-aware ink, not the fixed black label-on-fill ink`, () => {
        const block = ruleBlock(css, name);
        assert.ok(block, `missing rule: ${name}`);
        assert.match(block, /color:\s*var\(--text-primary\)\s*;/);
        assert.doesNotMatch(block, /--color-primary-contrast/);
    });
}

test('the fixed black ink fails AA on the dark theme tertiary surface', () => {
    const black = parseOklch(token('--color-primary-contrast'));
    const surface = parseOklch(token('--bg-tertiary'));
    const before = contrast(black, surface);
    assert.ok(before < 4.5, `expected fixed black to fail AA, got ${before.toFixed(2)}:1`);
});

test('theme-aware foreground clears AA on the dark theme tertiary surface', () => {
    const ink = parseOklch(token('--text-primary'));
    const surface = parseOklch(token('--bg-tertiary'));
    const after = contrast(ink, surface);
    assert.ok(after >= 4.5, `state ink must meet AA, got ${after.toFixed(2)}:1`);
});
