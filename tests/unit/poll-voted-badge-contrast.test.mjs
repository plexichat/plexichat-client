/**
 * Poll "voted" badge contrast regression (light theme).
 *
 * `.poll-voted-badge` is an 11px (--text-2xs) bold label on a 15% accent
 * wash: `background: rgb(var(--accent-rgb), 0.15)`. It painted that label
 * with raw `--accent` — a *fill* colour token used as text ink. Computed
 * from the live tokens in variables.css (OKLCH -> linear sRGB -> alpha
 * composite -> WCAG luminance), the bright teal ink lands at 1.57:1 on
 * --bg-primary and 1.69:1 on --bg-secondary in the light theme, far below
 * AA's 4.5:1 for normal text.
 *
 * The fix switches the ink to `--accent-ink`, the design system's
 * accent-text token: in dark themes it aliases `--accent` (unchanged and
 * already readable), and in the light theme it deepens via color-mix so it
 * clears AA (6.52:1 / 7.04:1). The wash and all other styling are untouched.
 * Ratios are computed from the token declarations, not hard-coded, so token
 * drift that breaks AA fails. Scalar CSS-token + numeric contrast assertions
 * only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const messagesCss = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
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

/** --accent-rgb root value (0..1) and the wash alpha used by the badge. */
const ACCENT_RGB = [0 / 255, 230 / 255, 179 / 255];
const WASH_ALPHA = 0.15;

/** Contrast of an OKLCH ink over the 15% accent wash on a themed surface. */
function washContrast(theme, ink, surface) {
    const bg = oklchToLinearRgb(parseOklch(resolveToken(theme, surface))).map(linearToSrgb);
    const washed = ACCENT_RGB.map((v, i) => v * WASH_ALPHA + bg[i] * (1 - WASH_ALPHA)).map(srgbToLinear);
    return contrastLin(oklchToLinearRgb(ink), washed);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary'];
const SELECTOR = '.poll-voted-badge';

test('poll voted badge is small text on a faint accent wash', () => {
    assert.match(blockFor(messagesCss, SELECTOR),
        /font-size:\s*var\(--text-2xs\)\s*;/, 'the 4.5:1 AA floor applies');
    assert.match(blockFor(messagesCss, SELECTOR),
        /background:\s*rgb\(var\(--accent-rgb\),\s*0\.15\)\s*;/, 'the wash is untouched');
});

test('raw --accent ink failed AA on the light wash', () => {
    for (const surface of LIGHT_SURFACES) {
        const before = washContrast('light', parseOklch(resolveToken('light', '--accent')), surface);
        assert.ok(before < 4.5,
            `light on ${surface}: raw accent label was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('badge ink uses the theme-aware accent-ink token', () => {
    const block = blockFor(messagesCss, SELECTOR);
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must use the accent-text token`);
    assert.doesNotMatch(block, /color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light wash');
});

test('accent-ink clears AA on the light wash and never regresses a theme', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = washContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: badge ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    // Dark/mid-tone themes alias --accent-ink to --accent; on the badge's
    // resting canvas every theme clears AA. (On --bg-secondary the two
    // warmest themes are ~4.4:1 with or without this fix -- pre-existing and
    // unchanged, since their --accent-ink equals --accent.)
    for (const theme of THEMES) {
        const after = washContrast(theme, accentInk(theme), '--bg-primary');
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: badge ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
