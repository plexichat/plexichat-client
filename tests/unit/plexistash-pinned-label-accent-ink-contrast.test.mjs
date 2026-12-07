/**
 * PlexiStash "Pinned" label ink contrast regression (light theme).
 *
 * `.plexistash-file-pinned` is the 9px uppercase "Pinned" label with a push-pin
 * glyph rendered on PlexiStash file-manager cards when an item is pinned. It
 * paints its ink with `color: var(--accent)` -- the raw accent *fill* colour --
 * on the file card's `var(--bg-primary)` surface, and on `var(--accent-soft)`
 * when the card is selected. In the light theme `--accent` stays a bright teal
 * (oklch 78% 0.17 165deg) while the card and the wash composite to a
 * near-white mint surface, so the label computes to ~1.4-1.9:1 from the live
 * tokens (OKLCH -> linear sRGB, tint alpha-composited over the surface in sRGB
 * -> WCAG luminance) -- far below WCAG AA's 4.5:1 text floor.
 *
 * `--accent-ink` is the token's declared "accent used as *ink*" counterpart:
 * dark themes alias it to `--accent` (unchanged), the light theme deepens it
 * with color-mix so small text clears AA. The fix switches only this label's
 * ink, leaving the card background, wash, geometry and render path untouched.
 * Ratios come from the live token declarations, not hard-coded values, so
 * token drift that breaks AA fails this test.
 *
 * Distinct surface from the already-fixed `.plexistash-file-icon` tile glyph,
 * view-toggle ink, active tab/collection/version-current/view-item rules;
 * none of those selectors cover the pinned label.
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

/** Linear-sRGB background of a plain themed surface. */
function plainBg(theme, surface) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, surface)));
}

/** Linear-sRGB background of the accent-soft wash over a themed surface. */
function washedBg(theme, surface) {
    const { color: tint, alpha } = accentSoft(theme);
    const bg = plainBg(theme, surface).map(linearToSrgb);
    const tintSrgb = oklchToLinearRgb(tint).map(linearToSrgb);
    return tintSrgb.map((v, i) => v * alpha + bg[i] * (1 - alpha)).map(srgbToLinear);
}

/** WCAG contrast of an OKLCH ink over a precomputed linear-sRGB background. */
function contrast(ink, bgLin) { return contrastLin(oklchToLinearRgb(ink), bgLin); }

const SELECTOR = '.plexistash-file-pinned';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const block = blockFor(css, SELECTOR);

test('pinned label is small uppercase text on the untouched card surface', () => {
    assert.match(block, /font-size:\s*9px\s*;/, 'the label is a 9px text marker');
    assert.match(block, /text-transform:\s*uppercase\s*;/, 'the label reads as uppercase text');
    assert.doesNotMatch(block, /background(?:-color)?:/,
        'the card/wash background is untouched by this fix');
});

test('raw --accent fill ink failed AA on light card surfaces and the selected wash', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const plain = contrast(rawInk, plainBg('light', surface));
        const washed = contrast(rawInk, washedBg('light', surface));
        assert.ok(plain < 4.5,
            `light on ${surface}: raw fill ink was ${plain.toFixed(2)}:1 (expected < 4.5)`);
        assert.ok(washed < 4.5,
            `light accent-soft wash on ${surface}: raw fill ink was ${washed.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('pinned label uses the theme-aware accent-ink token', () => {
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must use the accent-text token for its label ink`);
    assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light card surface');
});

test('accent-ink clears AA on light card surfaces and the selected wash', () => {
    // The light theme is the failing text-ink case: hold it to AA's 4.5:1.
    for (const surface of LIGHT_SURFACES) {
        const plain = contrast(accentInk('light'), plainBg('light', surface));
        const washed = contrast(accentInk('light'), washedBg('light', surface));
        assert.ok(plain >= 4.5,
            `light on ${surface}: label ink was ${plain.toFixed(2)}:1 (expected >= 4.5)`);
        assert.ok(washed >= 4.5,
            `light accent-soft wash on ${surface}: label ink was ${washed.toFixed(2)}:1 (expected >= 4.5)`);
    }
    // Dark themes keep the accent alias unchanged and clear AA on card
    // surfaces; the translucent wash is held to the 3:1 non-text floor.
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const plain = contrast(accentInk(theme), plainBg(theme, '--bg-primary'));
        assert.ok(plain >= 4.5,
            `${theme ?? 'root'} on --bg-primary: label ink was ${plain.toFixed(2)}:1 (expected >= 4.5)`);
        const washed = contrast(accentInk(theme), washedBg(theme, '--bg-secondary'));
        assert.ok(washed >= 3,
            `${theme ?? 'root'} wash: label ink was ${washed.toFixed(2)}:1 (expected >= 3)`);
    }
});

test('the pinned label is live in the PlexiStash file-manager cards', () => {
    assert.match(itemsJs, /pinMark\.className\s*=\s*'plexistash-file-pinned';/,
        'the file-manager card grid renders the pinned label');
    assert.match(itemsJs, /document\.createTextNode\('Pinned'\)/,
        'the label carries visible text, not just a glyph');
});
