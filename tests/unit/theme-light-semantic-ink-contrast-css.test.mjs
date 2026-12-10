/**
 * Light-theme semantic ink contrast regression.
 *
 * The light block deepens the semantic tokens so they work both as ink on
 * the page and as fills under white text. That tuning only cleared AA on
 * the near-white surfaces: on --bg-hover (86% lightness, the darkest light
 * surface, painted under hovered/selected rows) the live tokens computed
 * to ~3.67:1 (--success/--good), ~3.71:1 (--warning) and ~4.31:1
 * (--error/--danger) -- below WCAG AA's 4.5:1 for the status/helper text
 * that sits on those rows. The block now deepens each token a few
 * lightness points, which raises contrast against the light surfaces and
 * against white label ink on the fills at the same time.
 *
 * Ratios are computed from the live tokens in variables.css (OKLCH ->
 * linear sRGB, unclipped, matching the sibling theme contrast tests), not
 * hard-coded, so future token drift fails here. Scalar assertions only.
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

/** Resolve a token in the light block, following var() aliases, else :root. */
function resolveLightToken(name) {
    const blocks = [themeBlock('light'), variablesCss];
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
    assert.ok(value, `missing token in light/root: ${name}`);
    return value;
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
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

function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];
const INK_TOKENS = ['--success', '--good', '--warning', '--error', '--danger', '--danger-hover'];
const WHITE = { L: 1, C: 0, h: 0 };

test('light block declares deepened semantic ink tokens', () => {
    const block = themeBlock('light');
    assert.match(block, /--success:\s*oklch\(44% 0\.15 148deg\);/);
    assert.match(block, /--good:\s*oklch\(44% 0\.15 148deg\);/);
    assert.match(block, /--warning:\s*oklch\(46% 0\.13 70deg\);/);
    assert.match(block, /--error:\s*oklch\(47% 0\.18 25deg\);/);
    assert.match(block, /--danger:\s*oklch\(47% 0\.18 25deg\);/);
    assert.match(block, /--danger-hover:\s*oklch\(42% 0\.17 25deg\);/);
});

test('previous light semantic tones failed AA as ink on --bg-hover (non-vacuity)', () => {
    const bgHover = parseOklch(resolveLightToken('--bg-hover'));
    const previous = {
        '--success': 'oklch(50% 0.15 148deg)',
        '--warning': 'oklch(52% 0.13 70deg)',
        '--error': 'oklch(50% 0.18 25deg)',
    };
    for (const [token, value] of Object.entries(previous)) {
        const ratio = contrast(parseOklch(value), bgHover);
        assert.ok(ratio < 4.5,
            `expected previous ${token} tone to fail AA on light --bg-hover, got ${ratio.toFixed(2)}:1`);
    }
});

test('light semantic ink clears AA on every light surface', () => {
    for (const token of INK_TOKENS) {
        const ink = parseOklch(resolveLightToken(token));
        for (const surface of SURFACES) {
            const bg = parseOklch(resolveLightToken(surface));
            const ratio = contrast(ink, bg);
            assert.ok(ratio >= 4.5,
                `${token} on light ${surface} failed AA: ${ratio.toFixed(2)}:1`);
        }
    }
});

test('white label ink still clears AA on the light semantic fills', () => {
    for (const token of INK_TOKENS) {
        const fill = parseOklch(resolveLightToken(token));
        const ratio = contrast(WHITE, fill);
        assert.ok(ratio >= 4.5,
            `white on light ${token} fill failed AA: ${ratio.toFixed(2)}:1`);
    }
});
