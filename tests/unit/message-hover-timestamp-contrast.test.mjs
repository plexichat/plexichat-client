/**
 * Hover/focus timestamp contrast regression on dark message surfaces.
 *
 * `.message-hover-timestamp` (the compact-row timestamp revealed on hover or
 * keyboard focus) painted --text-muted ink on the channel surface
 * --bg-secondary at font-size --text-2xs, then composited the reveal at
 * `opacity: 0.7 !important`. Computed from the live tokens in variables.css
 * (OKLCH -> linear sRGB -> alpha composite -> WCAG luminance), that dimming
 * lands at:
 *
 *   root / dark: 3.85:1     midnight / abyss: 3.02:1
 *   forest: 3.31:1          ocean (default): 3.31:1
 *   sunset: 3.28:1          nord: 4.16:1
 *
 * All below AA's 4.5:1 for normal-size text (--text-2xs). The ink itself
 * clears 5.25-6.83:1 at full opacity, so the fix reveals at opacity 1
 * instead of alpha-dimming, while keeping opacity 0 for the hidden state.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const messagesCss = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, line-anchored). */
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

function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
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
function luminance(lin) {
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function contrast(a, b) {
    return contrastLin(oklchToLinearRgb(a), oklchToLinearRgb(b));
}
function dimmedContrast(ink, surface, alpha) {
    const fg = oklchToLinearRgb(ink).map(linearToSrgb);
    const bg = oklchToLinearRgb(surface).map(linearToSrgb);
    const mixed = fg.map((v, i) => srgbToLinear(v * alpha + bg[i] * (1 - alpha)));
    return contrastLin(mixed, bg.map(srgbToLinear));
}

const DARK_THEMES = [null, 'dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const REVEALS = [
    '.message:hover .message-hover-timestamp',
    '.message:focus-visible .message-hover-timestamp',
];

test('hover/focus timestamp keeps muted ink and reveals at full opacity', () => {
    const base = blockFor(messagesCss, '.message-hover-timestamp');
    assert.match(base, /font-size:\s*var\(--text-2xs\)\s*;/, 'micro text, so the 4.5:1 AA floor applies');
    assert.match(base, /color:\s*var\(--text-muted\)\s*;/, 'de-emphasis must come from the muted token');
    assert.match(base, /opacity:\s*0\s*!important\s*;/, 'hidden state still hides via opacity 0');
    for (const sel of REVEALS) {
        const b = blockFor(messagesCss, sel);
        assert.match(b, /opacity:\s*1\s*!important\s*;/, `${sel} reveals at full opacity`);
        assert.doesNotMatch(b, /opacity:\s*0?\.[0-9]/, `${sel} must not alpha-dim below AA`);
    }
});

test('the message surface and ink resolve to OKLCH tokens in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        assert.match(resolveToken(theme, '--bg-secondary'), /^oklch\(/, `${theme ?? 'root'} surface`);
        assert.match(resolveToken(theme, '--text-muted'), /^oklch\(/, `${theme ?? 'root'} ink`);
    }
});

test('the old 0.7-dimmed muted ink failed AA on the message surface', () => {
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--text-muted'));
        const before = dimmedContrast(ink, surface, 0.7);
        assert.ok(before < 4.5, `${theme ?? 'root'}: dimmed timestamp was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
    const oceanBefore = dimmedContrast(
        parseOklch(resolveToken('ocean', '--text-muted')),
        parseOklch(resolveToken('ocean', '--bg-secondary')),
        0.7,
    );
    assert.ok(oceanBefore < 3.5, `default ocean timestamp was ${oceanBefore.toFixed(2)}:1`);
});

test('undimmed --text-muted clears AA on the message surface in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--text-muted'));
        const after = contrast(ink, surface);
        assert.ok(after >= 4.5, `${theme ?? 'root'}: timestamp ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
