/**
 * Sunset accent-ink contrast regression.
 *
 * `--accent-ink` aliases `--accent` in every dark theme, so the accent
 * itself is the ink for links, labels and glyphs there. Sunset declared
 * the darkest accent pair of the dark themes (resting 65% lightness,
 * hover 60%). The resting ink cleared AA on every sunset surface
 * (worst case 4.90:1 on --bg-hover), but `--accent-ink-hover` -- the
 * hover colour of every accent link and ghost button -- sat at 4.33:1
 * on --bg-tertiary, 4.09:1 on --bg-elevated and 3.99:1 on --bg-hover,
 * below WCAG AA's 4.5:1 for text.
 *
 * The sunset block now declares its accent pair at 70% (hover 65%),
 * keeping hover darker than resting by the same 5-point step. Both ink
 * tokens clear AA on every sunset surface, and the canonical on-accent
 * ink token (--color-primary-contrast / --text-on-accent, black) still
 * clears AA on both accent fills.
 *
 * Ratios are computed from the live tokens in variables.css, not
 * hard-coded, so future token drift fails here. Scalar CSS-text +
 * numeric assertions only -- no DOM construction.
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

/** Resolve a token, following var() aliases, sunset block first then :root. */
function resolveToken(name) {
    const blocks = [themeBlock('sunset'), variablesCss];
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
    assert.ok(value, `missing token in sunset/root: ${name}`);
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

test('sunset block declares the lifted accent pair', () => {
    const block = themeBlock('sunset');
    assert.match(block, /--accent:\s*oklch\(70% 0\.2 25deg\);/);
    assert.match(block, /--accent-hover:\s*oklch\(65% 0\.2 25deg\);/);
});

test('the previous sunset hover ink failed AA on sunset surfaces (non-vacuity)', () => {
    // The value this block used to declare for --accent-hover.
    const ink = { L: 0.60, C: 0.2, h: 25 };
    for (const surface of ['--bg-tertiary', '--bg-elevated', '--bg-hover']) {
        const bg = parseOklch(resolveToken(surface));
        const before = contrast(ink, bg);
        assert.ok(before < 4.5,
            `expected the previous hover lightness to fail AA on sunset ${surface}, got ${before.toFixed(2)}:1`);
    }
});

test('accent ink and its hover clear AA on every sunset surface', () => {
    for (const token of ['--accent-ink', '--accent-ink-hover']) {
        const ink = parseOklch(resolveToken(token));
        for (const surface of SURFACES) {
            const bg = parseOklch(resolveToken(surface));
            const ratio = contrast(ink, bg);
            assert.ok(ratio >= 4.5,
                `${token} on sunset ${surface} failed AA: ${ratio.toFixed(2)}:1`);
        }
    }
});

test('on-accent ink (black) still clears AA on both sunset accent fills', () => {
    const onAccent = parseOklch(resolveToken('--color-primary-contrast'));
    for (const fill of ['--accent', '--accent-hover']) {
        const ratio = contrast(onAccent, parseOklch(resolveToken(fill)));
        assert.ok(ratio >= 4.5,
            `${'--color-primary-contrast'} on sunset ${fill} fill failed AA: ${ratio.toFixed(2)}:1`);
    }
});
