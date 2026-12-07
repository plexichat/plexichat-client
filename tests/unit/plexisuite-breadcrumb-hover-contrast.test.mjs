/**
 * PlexiSuite breadcrumb link hover ink contrast regression (light theme).
 *
 * `.plexisuite-breadcrumb-link:hover` paints its visible crumb label with
 * `color: var(--accent)` -- the raw accent *fill* colour -- on
 * `background: var(--accent-soft)`, a translucent accent tint wash
 * (`color-mix(in oklch, <accent> 16%, transparent)`). In the light theme
 * `--accent` stays a bright teal (oklch 78% 0.17 165deg) while the wash
 * composites to a pale mint surface, so the label computes to ~1.4-1.6:1
 * from the live tokens (OKLCH -> linear sRGB, tint alpha-composited over the
 * panel surface in sRGB -> WCAG luminance) -- far below AA's 4.5:1 for the
 * 14px (--text-sm) text this breadcrumb uses.
 *
 * The fix switches only that ink to `--accent-ink`, the design system's
 * accent-text token: dark themes alias it to `--accent` (unchanged), while
 * the light theme deepens it with color-mix so it clears AA (~5.7-6.8:1).
 * The wash, link geometry and render path are untouched. Ratios come from
 * the live token declarations, not hard-coded, so token drift that breaks
 * AA fails this test.
 *
 * This is a distinct surface from the already-fixed PlexiStash breadcrumb
 * root hover ink and from the PlexiSuite workspace app-chip / suite rail
 * active ink rules; none of those selectors cover
 * `.plexisuite-breadcrumb-link:hover`.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/suite/launcher.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const homeViewJs = readFileSync(new URL('../../src/js/suite/launcher/home-view.js', import.meta.url), 'utf8');

/** All top-level declaration blocks for an exact selector (comments stripped). */
function blocksFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    const out = [];
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) { out.push(plain.slice(open + 1, i)); break; }
            }
        }
    }
    return out;
}
function blockFor(cssText, selector) {
    const blocks = blocksFor(cssText, selector);
    assert.ok(blocks.length, `missing CSS rule: ${selector}`);
    return blocks[0];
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
    for (let hops = 0; hops < 6 && value && value.startsWith('var('); hops += 1) {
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

const SELECTOR = '.plexisuite-breadcrumb-link:hover';
const BASE = '.plexisuite-breadcrumb-link';
const PARENT = '.plexisuite-breadcrumb';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const block = blockFor(css, SELECTOR);
const baseBlock = blockFor(css, BASE);
const parentBlock = blocksFor(css, PARENT).find((b) => /font-size:/.test(b));
assert.ok(parentBlock, `missing font-size in CSS rule: ${PARENT}`);

/** The translucent accent tint declared by --accent-soft (color-mix in oklch). */
function softPercent(theme) {
    const raw = resolveToken(theme, '--accent-soft');
    const m = raw.match(
        /color-mix\(\s*in oklch,\s*oklch\([\d.]+%\s+[\d.]+\s+[\d.]+deg\)\s+([\d.]+)%\s*,\s*transparent\s*\)/,
    );
    assert.ok(m, `unexpected --accent-soft mix: ${raw}`);
    return Number(m[1]) / 100;
}

/** Contrast of an OKLCH ink over the accent-tint wash on a panel surface. */
function washContrast(theme, ink, surface) {
    const pct = softPercent(theme);
    const accentSrgb = oklchToLinearRgb(parseOklch(resolveToken(theme, '--accent'))).map(linearToSrgb);
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    // CSS alpha-composites the sRGB tint over the surface in sRGB space.
    const washed = accentSrgb.map((v, i) => v * pct + bg[i] * (1 - pct)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

test('breadcrumb link is small text on a translucent accent tint wash', () => {
    assert.match(parentBlock, /font-size:\s*var\(--text-sm\)\s*;/,
        'the breadcrumb inherits 14px => 4.5:1 AA floor');
    assert.match(baseBlock, /text-decoration:\s*none\s*;/,
        'the hovered crumb is an underlined-none text link');
    assert.match(block, /background:\s*var\(--accent-soft\)\s*;/,
        'the translucent accent tint wash is untouched');
    assert.ok(softPercent('light') > 0 && softPercent('light') <= 1,
        'wash alpha parsed from the live token');
});

test('raw --accent fill ink failed AA on the light accent-soft wash', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = washContrast('light', rawInk, surface);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('breadcrumb link hover ink uses the theme-aware accent-ink token', () => {
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must use the accent-text token`);
    assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light wash');
});

test('accent-ink clears AA on the wash and never regresses a theme', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = washContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: breadcrumb ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES) {
        if (theme !== 'light') {
            assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
                `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        }
        const after = washContrast(theme, accentInk(theme), '--bg-primary');
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: breadcrumb ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});

test('the hovered crumb is a live PlexiSuite text link', () => {
    assert.match(homeViewJs, /homeLink\.className\s*=\s*'plexisuite-breadcrumb-link';/,
        'updateBreadcrumb renders the Suite-home crumb that exposes this rule');
    assert.match(homeViewJs, /homeLink\.textContent\s*=\s*'Suite';/,
        'the Suite crumb carries a visible text label');
    assert.match(homeViewJs, /link\.className\s*=\s*'plexisuite-breadcrumb-link';/,
        'user-supplied crumbs share the same hover rule');
    assert.match(homeViewJs, /homeLink\.addEventListener\(\s*'click'/,
        'the crumb is an active navigation control');
});
