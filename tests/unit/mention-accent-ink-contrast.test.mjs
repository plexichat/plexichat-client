/**
 * Rendered @mention ink contrast regression (light theme).
 *
 * `.mention` is the inline span the message renderer emits for `@user`
 * (src/js/mentions.js). It paints its ink with `color: var(--accent)` -- the
 * raw accent *fill* colour -- on `background: rgb(var(--accent-rgb), 0.3)`,
 * a light accent tint/wash. In the light theme `--accent` stays a bright teal
 * (oklch 78% 0.17 165deg) while the wash composites to a near-white mint, so
 * the mention name computes to ~1.45:1 from the live tokens (OKLCH -> linear
 * sRGB, tint alpha-composited over the surface in sRGB -> WCAG luminance) --
 * far below WCAG AA's 4.5:1 text floor.
 *
 * `--accent-ink` is the token's declared "accent used as *ink*" counterpart:
 * dark themes alias it to `--accent` (unchanged), the light theme deepens it
 * with color-mix so small text clears AA. The fix switches only this span's
 * ink, leaving the tint wash, geometry and render path untouched.
 *
 * Distinct surface from the already-fixed mention surfaces: `.mention-me`
 * (white ink), `.mention.role-mention` (accent-ink pill), the autocomplete
 * dropdown, and every pinned-label / file-icon / breadcrumb / panel fix.
 * None of those selectors cover the plain rendered `.mention` span.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/mentions.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const mentionsJs = readFileSync(new URL('../../src/js/mentions.js', import.meta.url), 'utf8');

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

/** --accent-rgb as [r,g,b] for the rgb(var(--accent-rgb), a) tint wash. */
function accentRgb(theme) {
    const raw = resolveToken(theme, '--accent-rgb');
    const m = raw.match(/^(\d+)\s*,\s*(\d+)\s*,\s*(\d+)$/);
    assert.ok(m, `unexpected --accent-rgb: ${raw}`);
    return [Number(m[1]), Number(m[2]), Number(m[3])];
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

/** Linear-sRGB background of rgb(var(--accent-rgb), alpha) over a themed surface. */
function tintedBg(theme, surface, alpha) {
    const tint = accentRgb(theme).map((v) => v / 255);
    const bg = plainBg(theme, surface).map(linearToSrgb);
    return tint.map((v, i) => v * alpha + bg[i] * (1 - alpha)).map(srgbToLinear);
}

/** WCAG contrast of an OKLCH ink over a precomputed linear-sRGB background. */
function contrast(ink, bgLin) { return contrastLin(oklchToLinearRgb(ink), bgLin); }

const SELECTOR = '.mention';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const block = blockFor(css, SELECTOR);

test('rendered @mention is live text on the untouched accent tint wash', () => {
    assert.match(mentionsJs, /<span class="mention \$\{token\.isMe \? 'mention-me' : ''\}" data-user-id=/,
        'the message renderer emits the plain .mention span for @user text');
    assert.match(block, /background:\s*rgb\(var\(--accent-rgb\),\s*0\.3\)\s*;/,
        'the 30% accent tint wash is preserved by this fix');
});

test('raw --accent fill ink failed AA on the light tint wash and light surfaces', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const plain = contrast(rawInk, plainBg('light', surface));
        const wash = contrast(rawInk, tintedBg('light', surface, 0.3));
        const washHover = contrast(rawInk, tintedBg('light', surface, 0.5));
        assert.ok(plain < 4.5,
            `light ${surface}: raw fill ink was ${plain.toFixed(2)}:1 (expected < 4.5)`);
        assert.ok(wash < 4.5,
            `light 0.3 wash on ${surface}: raw fill ink was ${wash.toFixed(2)}:1 (expected < 4.5)`);
        assert.ok(washHover < 4.5,
            `light 0.5 hover wash on ${surface}: raw fill ink was ${washHover.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('rendered @mention uses the theme-aware accent-ink token', () => {
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must use the accent-text token for its mention ink`);
    assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light tint wash');
});

test('accent-ink clears AA on the light tint wash and light surfaces', () => {
    // The light theme is the failing text-ink case: hold it to AA's 4.5:1.
    for (const surface of LIGHT_SURFACES) {
        const plain = contrast(accentInk('light'), plainBg('light', surface));
        const wash = contrast(accentInk('light'), tintedBg('light', surface, 0.3));
        const washHover = contrast(accentInk('light'), tintedBg('light', surface, 0.5));
        assert.ok(plain >= 4.5,
            `light ${surface}: mention ink was ${plain.toFixed(2)}:1 (expected >= 4.5)`);
        assert.ok(wash >= 4.5,
            `light 0.3 wash on ${surface}: mention ink was ${wash.toFixed(2)}:1 (expected >= 4.5)`);
        assert.ok(washHover >= 4.5,
            `light 0.5 hover wash on ${surface}: mention ink was ${washHover.toFixed(2)}:1 (expected >= 4.5)`);
    }
    // Dark themes keep the accent alias unchanged and clear AA on plain
    // surfaces; the translucent wash is held to the 3:1 non-text floor.
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const plain = contrast(accentInk(theme), plainBg(theme, '--bg-primary'));
        assert.ok(plain >= 4.5,
            `${theme ?? 'root'} on --bg-primary: mention ink was ${plain.toFixed(2)}:1 (expected >= 4.5)`);
        const wash = contrast(accentInk(theme), tintedBg(theme, '--bg-secondary', 0.3));
        assert.ok(wash >= 3,
            `${theme ?? 'root'} 0.3 wash: mention ink was ${wash.toFixed(2)}:1 (expected >= 3)`);
    }
});
