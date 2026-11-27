/**
 * Artifact type-filter active-chip ink contrast regression (light theme).
 *
 * `renderTypeFilter()` in artifacts.js builds the artifact type segmented
 * control (role=tab, aria-selected) with one `.artifact-type-btn.active` chip.
 * That rule paints the chip label with `color: var(--accent)` -- the raw
 * accent *fill* token -- on `background: rgb(var(--accent-rgb), 0.15)`, a
 * 15% accent tint wash. The appended check glyph (WCAG 1.4.1 cue) used the
 * same raw fill. In the light theme `--accent-rgb` stays 0,230,179 and
 * `--accent` stays the bright mint fill (oklch 78% 0.17 165deg), so the ink
 * composites to ~1.41-1.69:1 from the live tokens (OKLCH -> linear sRGB,
 * tint alpha-composited over the surface -> WCAG luminance) -- far below AA's
 * 4.5:1 floor for the 12px chip label.
 *
 * `--accent-ink` is the declared "accent used as ink" counterpart: dark
 * themes alias it to --accent unchanged, and the light theme deepens it with
 * color-mix so small text clears AA. The fix switches only these two ink
 * declarations; the wash, border, glyph, geometry and render path are
 * untouched. Ratios are computed from live token declarations, not hard-coded.
 *
 * Distinct surface from all already-fixed contrast surfaces (server
 * invite-code text, PlexiStash link value / viewer link / pinned label /
 * file-icon / view-toggle active / active tab / collection / version-current
 * / view-item, PlexiSum reconnect status / error jump / search jump / wizard
 * step chip / hidden sheet tab / resolved comment / presence chip / filtered
 * column header / format-btn / context-menu hover / outline active ink,
 * toast action ink, @mention ink, PlexiSuite breadcrumb-link hover / workspace
 * app chip / suite rail active, QR hint, reply-ref, version badge, message
 * timestamps, new-messages count, artifact label, help tooltip badge, avatar
 * initials, danger/error pills, friend action, inline code, composer/form
 * controls, tooltip, voice button, data-export badges, status-message.success,
 * poll voted badge, Univer chrome, bot-tag, reply-not-loaded, PlexiScribe
 * findbar / ribbon-btn / outline active ink): none of those selectors cover
 * the artifact type filter's active chip or its check glyph.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/artifacts.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const artifactsJs = readFileSync(new URL('../../src/js/artifacts.js', import.meta.url), 'utf8');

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

/** Parse an `oklch(L% C hdeg)` value. */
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

/** The tint wash: rgb(var(--accent-rgb), alpha) from the live numeric token. */
function tintWash(alpha) {
    const raw = resolveToken('light', '--accent-rgb');
    const rgb = raw.split(',').map((v) => Number(v.trim()) / 255);
    assert.equal(rgb.length, 3, `unexpected --accent-rgb: ${raw}`);
    assert.ok(rgb.every((v) => Number.isFinite(v) && v >= 0 && v <= 1), 'accent-rgb channels in range');
    return { rgb, alpha };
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

/** Contrast of an OKLCH ink over the accent-rgb wash on a themed surface. */
function washContrast(theme, ink, surface, alpha) {
    const { rgb, alpha: a } = tintWash(alpha);
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    const washed = rgb.map((v, i) => v * a + bg[i] * (1 - a)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

const ACTIVE = '.artifact-type-btn.active';
const GLYPH = '.artifact-type-btn.active::after';
const ALPHA = 0.15;
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const activeBlock = blockFor(css, ACTIVE);
const glyphBlock = blockFor(css, GLYPH);

test('artifact type filter renders an active chip with its check cue', () => {
    assert.match(activeBlock, /background:\s*rgb\(var\(--accent-rgb\),\s*0\.15\)/,
        'the active chip keeps its accent tint wash');
    assert.match(glyphBlock, /content:\s*"\\f33e"/, 'the shape-cue check glyph is retained');
    assert.match(artifactsJs, /all\.className\s*=\s*"artifact-type-btn active"/,
        'the filter renders an active chip');
    assert.match(artifactsJs, /btn\.className\s*=\s*"artifact-type-btn"/,
        'the filter renders each type chip');
    assert.equal(tintWash(ALPHA).alpha, ALPHA, 'wash alpha parsed from the live rule');
});

test('raw --accent fill ink failed AA on the light tint wash', () => {
    const raw = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = washContrast('light', raw, surface, ALPHA);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('active chip label and check glyph use the theme-aware accent-ink token', () => {
    for (const [name, block] of [[ACTIVE, activeBlock], [GLYPH, glyphBlock]]) {
        assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
            `${name} must use the accent-text token`);
        assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
            `${name} raw --accent is a fill colour that fails AA on the light wash`);
    }
});

test('accent-ink clears AA on the light wash in every theme', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = washContrast('light', accentInk('light'), surface, ALPHA);
        assert.ok(after >= 4.5,
            `light on ${surface}: active-chip ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const after = washContrast(theme, accentInk(theme), '--bg-secondary', ALPHA);
        assert.ok(after >= 3,
            `${theme ?? 'root'} on --bg-secondary: active-chip ink was ${after.toFixed(2)}:1 (expected >= 3)`);
    }
});
