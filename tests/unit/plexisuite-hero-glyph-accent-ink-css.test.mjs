/**
 * PlexiSuite domain-home hero glyph ink contrast regression (light theme).
 *
 * `.plexisuite-hero-icon` is the Phosphor glyph rendered in the app domain
 * home hero (src/js/suite/launcher/domain-view.js mounts it with
 * createIcon(app.icon, 'plexisuite-hero-icon')). It paints that meaningful
 * glyph with `color: var(--accent)` -- the raw accent *fill* colour -- on
 * `background: var(--accent-soft)`, a 16% accent tint wash over the hero's
 * accent-tinted surface. In the light theme `--accent` stays the pale mint
 * fill (oklch 78% 0.17 165deg) while the wash composites to a near-white
 * mint, so the glyph computes well below WCAG's 3:1 non-text floor (and far
 * below the 4.5:1 floor for a small meaningful glyph). `--accent-ink` is the
 * palette's declared "accent used as ink" counterpart: dark themes alias it
 * to --accent unchanged, the light theme deepens it with color-mix. The fix
 * switches only this glyph's ink; the wash, size and geometry are untouched.
 *
 * Scalar source-text / live-token numeric assertions only -- no DOM,
 * no happy-dom, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/suite/launcher.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const domainViewJs = readFileSync(new URL('../../src/js/suite/launcher/domain-view.js', import.meta.url), 'utf8');

const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block of the first rule whose selector contains `needle`. */
function blockContaining(needle) {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        if (match[1].includes(needle)) return match[2];
    }
    assert.fail(`missing CSS rule containing: ${needle}`);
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

function accentInk(theme) {
    const raw = resolveToken(theme, '--accent-ink');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected accent-ink mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const accent = parseOklch(resolveToken(theme, '--accent'));
    return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
}

function accentSoft(theme) {
    const raw = resolveToken(theme, '--accent-soft');
    const m = raw.match(/color-mix\(\s*in oklch,\s*(oklch\([^)]+\))\s+([\d.]+)%,\s*transparent\s*\)/);
    assert.ok(m, `unexpected accent-soft mix: ${raw}`);
    return { color: parseOklch(m[1]), alpha: Number(m[2]) / 100 };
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
function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function washContrast(theme, ink, surface) {
    const { color: tint, alpha } = accentSoft(theme);
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    const tintSrgb = oklchToLinearRgb(tint).map(linearToSrgb);
    const washed = tintSrgb.map((v, i) => v * alpha + bg[i] * (1 - alpha)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

const SELECTOR = '.plexisuite-hero-icon';
const SURFACES = ['--bg-secondary', '--bg-primary', '--bg-tertiary', '--bg-elevated'];
const DARK_THEMES = ['dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const block = blockContaining(SELECTOR);

test('hero glyph keeps its token wash and size', () => {
    assert.match(block, /background:\s*var\(--accent-soft\)\s*;/, 'the accent tint wash is untouched');
    assert.match(block, /font-size:\s*1\.875rem\s*;/, 'glyph size is untouched');
});

test('hero glyph ink uses the theme-aware accent-ink token', () => {
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must paint its glyph with the accent-text token`);
    assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'the raw accent fill is too pale to read on the light accent wash');
});

test('raw accent fill failed the 3:1 non-text floor on the light wash', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of SURFACES) {
        const before = washContrast('light', rawInk, surface);
        assert.ok(before < 3,
            `light on ${surface}: raw fill glyph was ${before.toFixed(2)}:1 (expected < 3)`);
    }
});

test('accent-ink clears AA on the light wash and never regresses a theme', () => {
    for (const surface of SURFACES) {
        const after = washContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: hero glyph ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of DARK_THEMES) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme}: --accent-ink must stay an --accent alias`);
        const after = washContrast(theme, accentInk(theme), '--bg-secondary');
        assert.ok(after >= 3,
            `${theme} on --bg-secondary: hero glyph ink was ${after.toFixed(2)}:1 (expected >= 3)`);
    }
});

test('the styled hero glyph is mounted in the live suite app home', () => {
    assert.match(domainViewJs, /createIcon\(app\.icon,\s*'plexisuite-hero-icon'\)/,
        'the domain home mounts an app glyph with the styled class');
});
