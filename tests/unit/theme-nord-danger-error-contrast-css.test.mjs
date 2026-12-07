/**
 * Nord danger/error ink contrast regression.
 *
 * Nord is the highest-lightness theme, so this block already lifts its
 * primary/secondary/muted text tokens far above the dark-theme values.
 * The danger/error tokens had no Nord override and inherited the dark
 * :root value (oklch(66% 0.21 25deg)). That ink sat at ~3.97:1 on the
 * Nord secondary surface and ~2.91:1 on the elevated surface -- below
 * WCAG AA's 4.5:1 for the error/helper/toast text that consumes it.
 *
 * The Nord block now declares its own danger/error ink at 82% lightness
 * (hover fill at 86%), clearing AA on every Nord surface. Those tokens
 * also double as fills whose labels use the theme-aware --bg-primary
 * page ink (see button-danger-contrast.test.mjs); a lighter fill only
 * raises that ink-on-fill contrast, which is asserted here too.
 *
 * Ratios are computed from the live tokens in variables.css, not
 * hard-coded, so future token drift fails here. Plain string/attribute
 * assertions only -- no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for one [data-theme="..."] selector (comments stripped). */
function themeBlock(theme) {
    const plain = variablesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `[data-theme="${theme}"] {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced theme block: ${theme}`);
    return plain.slice(open + 1, close);
}

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** Resolve a token in the Nord block, following var() aliases, else :root. */
function resolveNordToken(name) {
    const blocks = [themeBlock('nord'), variablesCss];
    const read = (n) => {
        for (const block of blocks) {
            const m = block.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = read(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = read(inner[1].trim());
    }
    assert.ok(value, `missing token in nord/root: ${name}`);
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

const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];

test('nord block declares its own danger/error ink tokens', () => {
    const block = themeBlock('nord');
    assert.match(block, /--error:\s*oklch\(82% 0\.21 25deg\);/);
    assert.match(block, /--danger:\s*oklch\(82% 0\.21 25deg\);/);
    assert.match(block, /--danger-hover:\s*oklch\(86% 0\.21 25deg\);/);
});

test('inherited dark danger ink failed AA on nord surfaces (non-vacuity)', () => {
    // The :root value the nord block used to inherit, read live.
    const inherited = variablesCss.match(/--danger:\s*([^;]+);/)[1].trim();
    const ink = parseOklch(inherited);
    for (const surface of ['--bg-secondary', '--bg-elevated']) {
        const bg = parseOklch(resolveNordToken(surface));
        const before = contrast(ink, bg);
        assert.ok(before < 4.5,
            `expected inherited danger ink to fail AA on nord ${surface}, got ${before.toFixed(2)}:1`);
    }
});

test('nord danger/error ink clears AA on every nord surface', () => {
    for (const token of ['--error', '--danger']) {
        const ink = parseOklch(resolveNordToken(token));
        for (const surface of SURFACES) {
            const bg = parseOklch(resolveNordToken(surface));
            const ratio = contrast(ink, bg);
            assert.ok(ratio >= 4.5,
                `${token} on nord ${surface} failed AA: ${ratio.toFixed(2)}:1`);
        }
    }
});

test('page ink still clears AA on the nord danger fills', () => {
    const pageInk = parseOklch(resolveNordToken('--bg-primary'));
    for (const token of ['--danger', '--danger-hover']) {
        const fill = parseOklch(resolveNordToken(token));
        const ratio = contrast(pageInk, fill);
        assert.ok(ratio >= 4.5,
            `page ink on nord ${token} fill failed AA: ${ratio.toFixed(2)}:1`);
    }
});
