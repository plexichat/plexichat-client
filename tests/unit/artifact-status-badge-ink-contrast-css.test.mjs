/**
 * Artifact status-badge ink contrast regression (light theme).
 *
 * artifacts.js renders `.artifact-meta-item` chips and appends
 * `.artifact-badge-recorded` / `-transcript` / `-live` for the recorded,
 * transcript and live states. Each variant painted a bright hex ink over a
 * 12% wash of the same hue: legible on the dark surfaces, but in the light
 * theme the wash sits on the white --bg-secondary card while the ink stays
 * bright, so the label drops to ~1.6-2.2:1 -- far below AA's 4.5:1 floor for
 * 11px text.
 *
 * The fix binds ink and wash to the same semantic token per state (the
 * treatment `.plexisuite-status-badge` already uses): --error for recorded,
 * --accent-ink for transcript and --success for live. The dark appearance
 * keeps a coloured ink; every theme now clears AA.
 *
 * Ratios are computed from the live token declarations in variables.css
 * (OKLCH -> linear sRGB -> WCAG luminance, wash alpha-composited in sRGB),
 * not hard-coded. Scalar CSS/JS assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const artifactsCss = readFileSync(new URL('../../src/css/features/artifacts.css', import.meta.url), 'utf8');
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

/** A token as OKLCH, resolving the light theme's accent-ink color-mix. */
function tokenOklch(theme, name) {
    const raw = resolveToken(theme, name);
    const direct = parseOklchMaybe(raw);
    if (direct) return direct;
    const mix = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    if (mix) {
        const accent = parseOklch(resolveToken(theme, '--accent'));
        const keep = 1 - Number(mix[1]) / 100;
        return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
    }
    assert.fail(`unsupported token value for ${name} in ${theme ?? 'root'}: ${raw}`);
}

function parseOklchMaybe(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    return m ? { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) } : null;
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
function luminanceOfSrgb(rgb) {
    const [r, g, b] = srgbToLin(rgb);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastSrgb(a, b) {
    const la = luminanceOfSrgb(a), lb = luminanceOfSrgb(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Alpha-composite in sRGB, the way a browser paints a translucent wash. */
function overSrgb(fg, alpha, bg) {
    return fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));
}
function hexToSrgb(hex) {
    const h = hex.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
// [selector, emitted badge key, ink token, wash token]
const STATES = [
    ['.artifact-badge-recorded', 'recorded', '--error', '--error'],
    ['.artifact-badge-transcript', 'transcript', '--accent-ink', '--accent'],
    ['.artifact-badge-live', 'live', '--success', '--success'],
];
/** The pre-fix literal ink/wash pairs, kept only to document the failure. */
const OLD_LITERALS = [
    ['recorded', '#ff7b7b', '#ff5555'],
    ['transcript', '#36c5ff', '#00b7ff'],
    ['live', '#29d99b', '#00c88c'],
];

test('artifacts.js really emits the three status badge variants (non-vacuity)', () => {
    assert.match(artifactsJs, /artifact-badge-\$\{m\.badge\}/, 'badge class is derived from the meta entry');
    for (const [, key] of STATES) {
        assert.match(artifactsJs, new RegExp(`badge:\\s*["']${key}["']`), `${key} badge state is emitted`);
    }
});

test('each badge binds ink and wash to theme-aware semantic tokens', () => {
    const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const [selector, , inkToken, washToken] of STATES) {
        const rule = blockFor(artifactsCss, selector);
        assert.match(rule, new RegExp(`color:\\s*var\\(${escape(inkToken)}\\)\\s*;`),
            `${selector} must use ${inkToken} as ink`);
        assert.match(rule, new RegExp(`background:\\s*color-mix\\(\\s*in srgb,\\s*var\\(${escape(washToken)}\\)\\s+12%,\\s*transparent\\s*\\)\\s*;`),
            `${selector} must tint with ${washToken} at the original 12%`);
        assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(/,
            `${selector} must not keep a literal colour`);
    }
});

test('the old literal inks failed AA on the light-theme wash', () => {
    const surface = linToSrgb(oklchToLinearRgb(parseOklch(resolveToken('light', '--bg-secondary'))));
    for (const [label, inkHex, washHex] of OLD_LITERALS) {
        const wash = overSrgb(hexToSrgb(washHex), 0.12, surface);
        const before = contrastSrgb(hexToSrgb(inkHex), wash);
        assert.ok(before < 4.5, `${label}: old literal ink was ${before.toFixed(2)}:1, expected < 4.5`);
    }
});

test('the token ink clears AA on its 12% wash in every shipped theme', () => {
    for (const theme of THEMES) {
        const surface = linToSrgb(oklchToLinearRgb(parseOklch(resolveToken(theme, '--bg-secondary'))));
        for (const [selector, , inkToken, washToken] of STATES) {
            const ink = linToSrgb(oklchToLinearRgb(tokenOklch(theme, inkToken)));
            const wash = overSrgb(linToSrgb(oklchToLinearRgb(tokenOklch(theme, washToken))), 0.12, surface);
            const after = contrastSrgb(ink, wash);
            assert.ok(after >= 4.5,
                `${selector} in ${theme ?? 'root'}: ${inkToken} ink was ${after.toFixed(2)}:1, expected >= 4.5`);
        }
    }
});
