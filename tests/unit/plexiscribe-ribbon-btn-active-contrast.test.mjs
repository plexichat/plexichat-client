/**
 * PlexiScribe active toolbar-button ink contrast regression (light theme).
 *
 * `.ribbon-btn.active` paints the active ribbon/toggle button's ink with
 * `color: var(--accent)` — the raw accent *fill* colour — on a translucent
 * indigo tint wash, `rgb(99, 102, 241, 0.15)`, over the themed surface. The
 * button is 11px (--text-2xs) and its Phosphor icon glyph and any direct text
 * inherit that ink. Bright teal on a near-white wash computes to 1.28-1.54:1
 * from the live tokens (OKLCH -> linear sRGB, tint alpha-composited over the
 * surface in sRGB -> WCAG luminance) — below AA's 4.5:1 for text and even
 * below the 3:1 non-text floor.
 *
 * The fix switches only that ink to `--accent-ink`, the design system's
 * accent-text token: dark themes alias it to `--accent` (unchanged), while the
 * light theme deepens it with color-mix so it clears AA (5.32-6.42:1). The wash,
 * the accent border cue, the base rule and the forced-colors block are all
 * untouched. Ratios come from the live token declarations, not hard-coded, so
 * token drift that breaks AA fails this test.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const homeCommandsJs = readFileSync(
    new URL('../../src/js/plexiscribe/home-commands.js', import.meta.url),
    'utf8',
);
const toolbarTabsJs = readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/tabs.js', import.meta.url),
    'utf8',
);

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

/** The translucent tint wash declared on the active rule (comma or slash alpha). */
function findWash(blockText) {
    const m = blockText.match(
        /background:\s*rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*|\/\s*)([\d.]+)\s*\)/,
    );
    assert.ok(m, 'expected an rgb() tint wash on the active ribbon button');
    return { tint: [Number(m[1]), Number(m[2]), Number(m[3])].map((v) => v / 255), alpha: Number(m[4]) };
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

/** Contrast of an OKLCH ink over the active button's tint wash on a surface. */
function washContrast(theme, ink, surface, wash) {
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    // CSS alpha-composites an rgb() tint over the surface in sRGB space.
    const washed = wash.tint.map((v, i) => v * wash.alpha + bg[i] * (1 - wash.alpha)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

const SELECTOR = '.ribbon-btn.active';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const wash = findWash(blockFor(css, SELECTOR));

test('active ribbon button is small text on a translucent tint wash', () => {
    const base = blockFor(css, '.ribbon-btn');
    assert.match(base, /font-size:\s*var\(--text-2xs\)\s*;/,
        'ribbon buttons use small text, so the 4.5:1 AA floor applies');
    const block = blockFor(css, SELECTOR);
    assert.match(block, /background:\s*rgb\(99,\s*102,\s*241,\s*0\.15\)\s*;/,
        'the translucent tint wash is untouched');
    assert.match(block, /border-color:\s*rgb\(99,\s*102,\s*241,\s*0\.3\)\s*;/,
        'the accent boundary is untouched');
});

test('raw --accent fill ink failed AA on the light tint wash', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = washContrast('light', rawInk, surface, wash);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('active ribbon button ink uses the theme-aware accent-ink token', () => {
    const block = blockFor(css, SELECTOR);
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must use the accent-text token`);
    assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light wash');
});

test('accent-ink clears AA on the light wash and never regresses a theme', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = washContrast('light', accentInk('light'), surface, wash);
        assert.ok(after >= 4.5,
            `light on ${surface}: active button ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES) {
        const after = washContrast(theme, accentInk(theme), '--bg-primary', wash);
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: active button ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});

test('the active ribbon button is a live PlexiScribe toolbar state', () => {
    assert.match(homeCommandsJs, /querySelector\(['"]\[data-action="format-painter"\]['"]\)/,
        'the format-painter toolbar button is looked up');
    assert.match(homeCommandsJs, /\.classList\.add\(["']active["']\)/,
        'format-painter adds the active class that exposes this rule');
    assert.match(toolbarTabsJs, /className:\s*["']ribbon-btn ribbon-btn-icon["'][^}]*action:\s*["']format-painter["']/,
        'that button is a ribbon-btn, so .ribbon-btn.active is applied');
});
