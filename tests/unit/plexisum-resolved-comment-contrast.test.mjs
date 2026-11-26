/**
 * Resolved-cell-comment contrast regression on dark surfaces.
 *
 * `.plexisum-comment-item.is-resolved` is the resolved state of a PlexiSum
 * cell comment. Its 12px meta line (`.plexisum-comment-meta`) paints
 * --text-secondary ink, which clears AA on both dark surfaces
 * (--bg-primary / --bg-secondary: 7.61-11.15:1 in every theme). The whole
 * item was additionally composited at `opacity: 0.6`, dragging that meta
 * line down to 3.29-4.46:1 in 15 of the 16 theme/surface pairs -- below
 * WCAG AA's 4.5:1 floor for normal-size text. The fixed line-through already
 * carries the "resolved" state as a non-colour cue, so the fix removes the
 * alpha dimming and keeps the token at full opacity.
 *
 * Ratios are computed from the live tokens in variables.css (OKLCH -> linear
 * sRGB -> alpha composite -> WCAG luminance), so token drift that breaks AA
 * fails this test. Scalar CSS-token + numeric assertions only -- no DOM, no
 * happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plexisumCss = readFileSync(new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, line-anchored). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        assert.fail(`unbalanced CSS block for: ${selector}`);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

function resolveToken(theme, name) {
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
    const read = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = read(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = read(inner[1]);
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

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
function luminance(lin) {
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function contrast(a, b) {
    return contrastLin(oklchToLinearRgb(a), oklchToLinearRgb(b));
}
function dimmedContrast(ink, surface, alpha) {
    const fg = oklchToLinearRgb(ink).map(linearToSrgb);
    const bg = oklchToLinearRgb(surface).map(linearToSrgb);
    const mixed = fg.map((v, i) => srgbToLinear(v * alpha + bg[i] * (1 - alpha)));
    return contrastLin(mixed, bg.map(srgbToLinear));
}

const DARK_THEMES = [null, 'dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-primary', '--bg-secondary'];

test('resolved comment keeps its non-colour cue and no longer alpha-dims', () => {
    const resolved = blockFor(plexisumCss, '.plexisum-comment-item.is-resolved');
    assert.doesNotMatch(resolved, /\bopacity\s*:/, 'no opacity dimming: it pushed the meta line below AA');
    assert.match(resolved, /text-decoration:\s*line-through\s*;/, 'the resolved non-colour cue stays');
    const meta = blockFor(plexisumCss, '.plexisum-comment-meta');
    assert.match(meta, /color:\s*var\(--text-secondary\)\s*;/, 'de-emphasis must come from the ink token');
    assert.match(meta, /font-size:\s*var\(--text-xs\)\s*;/, '12px normal text, so the 4.5:1 AA floor applies');
});

test('the dark surfaces and secondary ink resolve to OKLCH tokens in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        for (const surface of SURFACES) {
            assert.match(resolveToken(theme, surface), /^oklch\(/, `${theme ?? 'root'} ${surface}`);
        }
        assert.match(resolveToken(theme, '--text-secondary'), /^oklch\(/, `${theme ?? 'root'} ink`);
    }
});

test('the old 0.6 dimming failed AA in the default ocean theme (bug is real)', () => {
    const ink = parseOklch(resolveToken('ocean', '--text-secondary'));
    for (const surface of SURFACES) {
        const before = dimmedContrast(ink, parseOklch(resolveToken('ocean', surface)), 0.6);
        assert.ok(before < 4.5, `ocean ${surface}: dimmed meta was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('the old 0.6 dimming failed AA across the dark themes', () => {
    let failed = 0;
    for (const theme of DARK_THEMES) {
        const ink = parseOklch(resolveToken(theme, '--text-secondary'));
        for (const surface of SURFACES) {
            const before = dimmedContrast(ink, parseOklch(resolveToken(theme, surface)), 0.6);
            if (before < 4.5) failed += 1;
        }
    }
    assert.ok(failed >= 12, `expected dimming to fail AA in >=12 theme/surface pairs, got ${failed}/16`);
});

test('undimmed --text-secondary clears AA on both dark surfaces in every theme', () => {
    for (const theme of DARK_THEMES) {
        const ink = parseOklch(resolveToken(theme, '--text-secondary'));
        for (const surface of SURFACES) {
            const after = contrast(ink, parseOklch(resolveToken(theme, surface)));
            assert.ok(after >= 4.5, `${theme ?? 'root'} ${surface}: meta ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
});
