/**
 * PlexiScribe outline (TOC) active-row link contrast regression (light theme).
 *
 * `.plexiscribe-outline-list .plexiscribe-toc-row.active a` paints the active
 * outline link with `color: var(--accent)` -- the raw accent *fill* colour --
 * on the row's 14% indigo tint wash, `background: rgb(99 102 241 / 0.14)`.
 * In the light theme `--accent` stays a bright teal while the wash composites
 * to a near-white surface, so the link computes to ~1.3-1.6:1 from the live
 * tokens (OKLCH -> linear sRGB, tint alpha-composited over the panel surface
 * in sRGB -> WCAG luminance) -- far below AA's 4.5:1 for normal text.
 *
 * The fix switches only that ink to `--accent-ink`, the design system's
 * accent-text token: dark themes alias it to `--accent` (unchanged), while
 * the light theme deepens it with color-mix so it clears AA (5.4-6.5:1).
 * The wash, the inset shape cue and the render path are untouched. Ratios
 * come from the live token declarations, not hard-coded, so token drift that
 * breaks AA fails this test.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/plexiscribe.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const tocJs = readFileSync(new URL('../../src/js/plexiscribe/toc.js', import.meta.url), 'utf8');
const outlineJs = readFileSync(new URL('../../src/js/plexiscribe/outline.js', import.meta.url), 'utf8');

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
    for (let hops = 0; hops < 5 && value && value.startsWith('var('); hops += 1) {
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

const ANCHOR = '.plexiscribe-outline-list .plexiscribe-toc-row.active a';
const ROW = '.plexiscribe-outline-list .plexiscribe-toc-row.active';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

const anchorBlock = blockFor(css, ANCHOR);
const washBlock = blocksFor(css, ROW).find((b) => /background:/.test(b));
assert.ok(washBlock, `missing tint-wash rule for ${ROW}`);

/** The translucent indigo tint wash declared on the active outline row. */
function wash(blockText) {
    const m = blockText.match(
        /background:\s*rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)\s*;/,
    );
    assert.ok(m, 'expected a background: rgb(R G B / A) tint wash');
    return { rgb: [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255], pct: Number(m[4]) / 100 };
}
const { rgb: washRgb, pct } = wash(washBlock);

/** Contrast of an OKLCH ink over the row's tint wash on a panel surface. */
function washContrast(theme, ink, surface) {
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    // CSS alpha-composites the sRGB tint over the surface in sRGB space.
    const washed = washRgb.map((v, i) => v * pct + bg[i] * (1 - pct)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

test('active outline row is a small link on a 14% indigo tint wash', () => {
    assert.match(washBlock,
        /background:\s*rgb\(\s*99\s+102\s+241\s*\/\s*0\.14\s*\)\s*;/,
        'the translucent indigo wash is untouched');
    assert.ok(pct > 0 && pct <= 1, 'wash alpha parsed from the live CSS');
});

test('raw --accent fill ink failed AA on the light tint wash', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = washContrast('light', rawInk, surface);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('active outline row anchor uses the theme-aware accent-ink token', () => {
    assert.match(anchorBlock, /color:\s*var\(--accent-ink\)\s*;/,
        `${ANCHOR} must use the accent-text token`);
    assert.doesNotMatch(anchorBlock, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light wash');
});

test('accent-ink clears AA on the wash and never regresses a theme', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = washContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: outline ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES) {
        const after = washContrast(theme, accentInk(theme), '--bg-secondary');
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-secondary: outline ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});

test('the active outline row anchor is a live PlexiScribe panel state', () => {
    assert.match(tocJs, /class="plexiscribe-toc-row"/,
        'buildTocHtml renders the outline row');
    assert.match(tocJs, /data-toc-target/,
        'each outline row carries a visible anchor link with a text label');
    assert.match(outlineJs, /classList\.toggle\(\s*['"]active['"]/,
        'the outline panel toggles .active on the current heading row');
});
