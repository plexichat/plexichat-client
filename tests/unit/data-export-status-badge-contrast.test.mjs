/**
 * Data-export status badge contrast regression (light theme).
 *
 * `.data-export-status.approved` and `.generating` are small bold badges
 * rendered on the theme-aware `--accent-soft` wash (a 16% accent tint over the
 * surface). They painted their labels with `--accent`, the raw accent *fill*
 * colour. Computed from the live tokens in variables.css (OKLCH -> linear sRGB
 * -> alpha composite -> WCAG luminance), the bright teal ink lands at
 * 1.37-1.65:1 on the light-theme surfaces, far below AA's 4.5:1 for normal
 * text.
 *
 * The fix switches the ink to `--accent-ink`, the design system's accent-text
 * token: dark themes alias it to `--accent` (unchanged), while the light theme
 * deepens it via color-mix so it clears AA (5.68-6.88:1). The wash and all
 * other styling are untouched. Ratios are computed from the token
 * declarations, not hard-coded, so token drift that breaks AA fails this test.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settingsCss = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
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

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** CSS text for one theme block (or the root palette when theme is null). */
function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

/** Resolve a token in a theme, following var() aliases, falling back to :root. */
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

/** The accent-text token: plain OKLCH alias, or the light-theme color-mix. */
function accentInk(theme) {
    const raw = resolveToken(theme, '--accent-ink');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected accent-ink mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const accent = parseOklch(resolveToken(theme, '--accent'));
    return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
}

/** The wash: `--accent-soft` = color-mix(in oklch, <accent> N%, transparent). */
function accentSoft(theme) {
    const raw = resolveToken(theme, '--accent-soft');
    const m = raw.match(/color-mix\(\s*in oklch,\s*(oklch\([^)]+\))\s+([\d.]+)%,\s*transparent\s*\)/);
    assert.ok(m, `unexpected accent-soft mix: ${raw}`);
    return { color: parseOklch(m[1]), alpha: Number(m[2]) / 100 };
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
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
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Contrast of an OKLCH ink over the themed accent-soft wash on a surface. */
function washContrast(theme, ink, surface, alphaOverride) {
    const { color: tint, alpha } = accentSoft(theme);
    const a = alphaOverride ?? alpha;
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    const tintSrgb = oklchToLinearRgb(tint).map(linearToSrgb);
    const washed = tintSrgb.map((v, i) => v * a + bg[i] * (1 - a)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const BADGES = ['.data-export-status.approved', '.data-export-status.generating'];
const ALPHAS = [0.16, 0.18]; // --accent-soft token, plus the generating rule's rgb() fallback

test('data export status badges are small bold text on the theme-aware accent-soft wash', () => {
    for (const selector of BADGES) {
        const base = blockFor(settingsCss, '.data-export-status');
        assert.match(base, /font-size:\s*var\(--text-xs\)\s*;/, 'the 4.5:1 AA floor applies');
        assert.match(base, /font-weight:\s*600\s*;/, 'the label is bold');
        const block = blockFor(settingsCss, selector);
        assert.match(block, /background:\s*var\(--accent-soft\b/, 'the wash is untouched');
    }
});

test('raw --accent fill ink failed AA on the light wash', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const alpha of ALPHAS) {
        for (const surface of LIGHT_SURFACES) {
            const before = washContrast('light', rawInk, surface, alpha);
            assert.ok(before < 4.5,
                `light on ${surface} at alpha ${alpha}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
        }
    }
});

test('data export status badge ink uses the theme-aware accent-ink token', () => {
    for (const selector of BADGES) {
        const block = blockFor(settingsCss, selector);
        assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
            `${selector} must use the accent-text token`);
        assert.doesNotMatch(block, /color:\s*var\(--accent[,)]/,
            'raw --accent is a fill colour that fails AA on the light wash');
    }
});

test('accent-ink clears AA on the light wash and never regresses a theme', () => {
    const ink = accentInk('light');
    for (const alpha of ALPHAS) {
        for (const surface of LIGHT_SURFACES) {
            const after = washContrast('light', ink, surface, alpha);
            assert.ok(after >= 4.5,
                `light on ${surface} at alpha ${alpha}: badge ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
    for (const theme of THEMES) {
        const after = washContrast(theme, accentInk(theme), '--bg-primary', 0.16);
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: badge ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
