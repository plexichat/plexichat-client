/**
 * PlexiStash file-type tile glyph ink contrast regression (light theme).
 *
 * `.plexistash-file-icon` is the 44x44 file-type tile rendered in the
 * PlexiStash file-manager card grid. It paints its 1.4rem Phosphor glyph with
 * `color: var(--accent)` -- the raw accent *fill* colour -- on
 * `background: var(--accent-soft)`, a 16% accent tint wash. In the light
 * theme `--accent` stays a bright teal (oklch 78% 0.17 165deg) while the wash
 * composites to a near-white mint surface, so the glyph computes to
 * ~1.4-1.7:1 from the live tokens (OKLCH -> linear sRGB, tint alpha-composited
 * over the surface in sRGB -> WCAG luminance) -- below WCAG AA's 4.5:1 text
 * floor (and the 3:1 non-text floor for a meaningful glyph).
 *
 * The token's own declaration says `--accent-ink` is "Accent used as *ink*
 * (link text, active labels, small glyphs) rather than as a fill": dark themes
 * alias it to `--accent` (unchanged), while the light theme deepens it with
 * color-mix so it clears AA. The fix switches only this glyph's ink, leaving
 * the wash, tile geometry and render path untouched. Ratios come from the
 * live token declarations, not hard-coded, so token drift that breaks AA
 * fails this test.
 *
 * Distinct surface from the already-fixed `.plexistash-tab.is-active`,
 * `.plexistash-collection.is-active`, `.plexistash-view-item.is-active`,
 * `.plexistash-version-current` and view-toggle ink rules; none of those
 * selectors cover this file-type tile.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/suite/plexistash.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const itemsJs = readFileSync(new URL('../../src/js/suite/launcher/domain-items.js', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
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
function washContrast(theme, ink, surface) {
    const { color: tint, alpha } = accentSoft(theme);
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    const tintSrgb = oklchToLinearRgb(tint).map(linearToSrgb);
    const washed = tintSrgb.map((v, i) => v * alpha + bg[i] * (1 - alpha)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

const SELECTOR = '.plexistash-file-icon';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const block = blockFor(css, SELECTOR);

test('file-type tile is a 1.4rem glyph on the untouched accent-soft wash', () => {
    assert.match(block, /background:\s*var\(--accent-soft\)\s*;/,
        'the translucent accent tint wash is untouched');
    assert.match(block, /font-size:\s*1\.4rem\s*;/, 'the tile carries a 1.4rem Phosphor glyph');
    assert.ok(accentSoft('light').alpha > 0 && accentSoft('light').alpha <= 1,
        'wash alpha parsed from the live token');
});

test('raw --accent fill ink failed AA on the light wash', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = washContrast('light', rawInk, surface);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('file-type tile glyph uses the theme-aware accent-ink token', () => {
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must use the accent-text token for its glyph`);
    assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light wash');
});

test('accent-ink clears AA on the light wash and the glyph floor in every theme', () => {
    // The light theme is the failing text-ink case: hold it to AA's 4.5:1.
    for (const surface of LIGHT_SURFACES) {
        const after = washContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: tile glyph ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    // A Phosphor glyph is a meaningful UI graphic, so the dark themes are held
    // to WCAG 1.4.11's 3:1 non-text floor (nord lands at ~4.3:1 on the wash).
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const after = washContrast(theme, accentInk(theme), '--bg-secondary');
        assert.ok(after >= 3,
            `${theme ?? 'root'} on --bg-secondary: tile glyph ink was ${after.toFixed(2)}:1 (expected >= 3)`);
    }
});

test('the file-type tile is a live PlexiStash file-manager panel glyph', () => {
    assert.match(itemsJs, /icon\.className\s*=\s*'plexistash-file-icon';/,
        'the file-manager card grid renders the tile');
    assert.match(itemsJs, /icon\.appendChild\(createIcon\(/,
        'the tile carries a visible Phosphor glyph');
});
