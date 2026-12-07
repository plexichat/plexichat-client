/**
 * Nord accent-ink contrast regression.
 *
 * Nord is the highest-lightness theme (surfaces run 25-40%), so its text
 * tokens were already lifted far above the dark-theme values. The accent was
 * not: `--accent-ink` aliases `--accent` in every dark theme, and Nord kept
 * the 72%-lightness accent. That ink sat at 4.18:1 on --bg-elevated and
 * 3.84:1 on --bg-hover -- below WCAG AA's 4.5:1 for the accent labels, links
 * and glyphs that consume it. `--accent-ink-hover` aliases `--accent-hover`
 * (68%) and was worse: 3.60:1 on elevated, 3.31:1 on hover.
 *
 * The Nord block now declares its own accent pair at 82% (hover 78%), which
 * clears AA on every Nord surface while keeping hover darker than resting.
 * Ratios are computed from the live tokens in variables.css, not hard-coded,
 * so future token drift fails here. Scalar CSS-text + numeric assertions
 * only -- no DOM construction.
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

test('nord block sets its own accent pair instead of inheriting the dark one', () => {
    const block = themeBlock('nord');
    assert.match(block, /--accent:\s*oklch\(82% 0\.1 210deg\);/);
    assert.match(block, /--accent-hover:\s*oklch\(78% 0\.1 210deg\);/);
});

test('the previous nord accent failed AA on nord surfaces (non-vacuity)', () => {
    // The value this block used to declare: oklch(72% 0.1 210deg).
    const ink = { L: 0.72, C: 0.1, h: 210 };
    for (const surface of ['--bg-elevated', '--bg-hover']) {
        const bg = parseOklch(resolveNordToken(surface));
        const before = contrast(ink, bg);
        assert.ok(before < 4.5,
            `expected the inherited accent to fail AA on nord ${surface}, got ${before.toFixed(2)}:1`);
    }
});

test('accent ink and its hover clear AA on every nord surface', () => {
    for (const token of ['--accent-ink', '--accent-ink-hover']) {
        const ink = parseOklch(resolveNordToken(token));
        for (const surface of SURFACES) {
            const bg = parseOklch(resolveNordToken(surface));
            const ratio = contrast(ink, bg);
            assert.ok(ratio >= 4.5,
                `${token} on nord ${surface} failed AA: ${ratio.toFixed(2)}:1`);
        }
    }
});
