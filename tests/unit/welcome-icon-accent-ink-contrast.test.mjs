/**
 * Welcome-icon badge contrast regression (light theme).
 *
 * src/js/app/init.js seeds the pre-load empty state with a `.welcome-icon`
 * Phosphor sparkle glyph while the messages list warms up. The badge sits on
 * an opaque light tint: `background: rgb(var(--accent-rgb), 0.12)` composited
 * over the light theme's white --bg-secondary. Its rule painted the glyph with
 * `color: var(--accent)` — the raw accent *fill* token. Computed from the live
 * tokens in variables.css (OKLCH -> linear sRGB -> WCAG luminance), the bright
 * mint fill lands at 1.72:1 on the 12% accent wash and 1.86:1 on white, far
 * below AA's 4.5:1 floor (and below even the 3:1 large-text floor).
 *
 * `--accent-ink` is the declared "accent used as ink" counterpart: dark themes
 * alias it to --accent unchanged, the light theme deepens it with color-mix so
 * small text clears AA. The fix switches only the ink declaration; the accent
 * wash, glyph size, geometry and render path are untouched. Ratios are computed
 * from live token declarations, not hard-coded.
 *
 * Distinct surface from all already-fixed contrast surfaces (artifact icon
 * tiles, PlexiSuite kicker/eyebrow, last-read label, Suite context-editor
 * Apply ink, Suite app-picker footer ink, artifact type filter ink, server
 * invite-code text, PlexiStash link value / viewer link / pinned label /
 * file-icon / view-toggle active / active tab / collection / version-current /
 * view-item, PlexiSum reconnect status / error jump / search jump / wizard step
 * chip / hidden sheet tab / resolved comment / presence chip / filtered column
 * header / format-btn / context-menu hover / outline active ink, toast action
 * ink, @mention ink, PlexiSuite breadcrumb-link hover / workspace app chip /
 * suite rail active, QR hint, reply-ref, version badge, message timestamps,
 * new-messages count ink, artifact label, help tooltip badge, avatar initials,
 * danger/error pills, friend action, inline code, composer/form controls,
 * tooltip, voice button, data-export badges, status-message.success, poll
 * voted badge, Univer chrome, bot-tag, reply-not-loaded, PlexiScribe findbar /
 * ribbon-btn / outline active ink): none of those selectors cover the
 * warm-up welcome-icon badge.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mainContentCss = readFileSync(new URL('../../src/css/layout/main-content.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const initJs = readFileSync(new URL('../../src/js/app/init.js', import.meta.url), 'utf8');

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
function linToSrgb(lin) {
    return lin.map((x) => {
        const c = x <= 0.0031308 ? 12.92 * x : 1.055 * (x ** (1 / 2.4)) - 0.055;
        return Math.max(0, Math.min(1, c));
    });
}
function srgbToLin(rgb) {
    return rgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrast(ink, surfaceLin) {
    const la = luminance(oklchToLinearRgb(ink));
    const lb = luminance(surfaceLin);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const SELECTOR = '.welcome-icon';
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const BLOCK = blockFor(mainContentCss, SELECTOR);

/** Accent-tint percentage read from the committed wash rule. */
const washMatch = BLOCK.match(/background:\s*rgb\(var\(--accent-rgb\),\s*([\d.]+)\)/);
assert.ok(washMatch, `${SELECTOR} must keep the theme-aware accent wash`);
const WASH = Number(washMatch[1]);

/** Linear RGB of `rgb(var(--accent-rgb) pct, bg-secondary)` compositing. */
function washLin(theme, pct) {
    const rgb = resolveToken(theme, '--accent-rgb').match(/(\d+),\s*(\d+),\s*(\d+)/);
    assert.ok(rgb, `missing --accent-rgb in ${theme ?? 'root'}`);
    const accentSrgb = rgb.slice(1).map(Number).map((c) => c / 255);
    const baseSrgb = linToSrgb(oklchToLinearRgb(parseOklch(resolveToken(theme, '--bg-secondary'))));
    return srgbToLin(accentSrgb.map((c, i) => pct * c + (1 - pct) * baseSrgb[i]));
}

test('the warm-up welcome-icon badge is live and sits on a 12% accent wash', () => {
    assert.match(initJs, /class="welcome-screen"><div class="welcome-icon">/, 'badge is emitted by init.js');
    assert.match(initJs, /<i class="ph ph-sparkle"><\/i>/, 'badge holds the sparkle glyph');
    assert.equal(WASH, 0.12, `${SELECTOR} keeps the 12% accent tint`);
    assert.match(BLOCK, /font-size:\s*var\(--text-2xl\)\s*;/, 'glyph is sized');
});

test('raw --accent fill ink failed AA on the light wash and opaque surfaces', () => {
    const raw = parseOklch(resolveToken('light', '--accent'));
    const before = contrast(raw, washLin('light', WASH));
    assert.ok(before < 4.5, `raw accent ink was ${before.toFixed(2)}:1 on the wash (expected < 4.5)`);
    assert.ok(before < 3, `raw accent ink was ${before.toFixed(2)}:1 — below the 3:1 large-text floor too`);
    for (const surface of ['--bg-secondary', '--bg-tertiary', '--bg-elevated']) {
        const onOpaque = contrast(raw, oklchToLinearRgb(parseOklch(resolveToken('light', surface))));
        assert.ok(onOpaque < 4.5, `light on ${surface}: raw accent ink was ${onOpaque.toFixed(2)}:1`);
    }
});

test('welcome-icon uses the theme-aware accent-ink token', () => {
    assert.match(BLOCK, /color:\s*var\(--accent-ink\)\s*;/, `${SELECTOR} must use --accent-ink`);
    assert.doesNotMatch(BLOCK, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        `${SELECTOR} must not use the raw --accent fill as ink`);
});

test('accent-ink clears AA on the light wash and never regresses another theme', () => {
    const ink = accentInk('light');
    const after = contrast(ink, washLin('light', WASH));
    assert.ok(after >= 4.5, `accent-ink was ${after.toFixed(2)}:1 on the wash (expected >= 4.5)`);
    for (const surface of ['--bg-secondary', '--bg-tertiary', '--bg-elevated']) {
        const onOpaque = contrast(ink, oklchToLinearRgb(parseOklch(resolveToken('light', surface))));
        assert.ok(onOpaque >= 4.5, `light on ${surface}: accent-ink was ${onOpaque.toFixed(2)}:1`);
    }
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
    }
});
