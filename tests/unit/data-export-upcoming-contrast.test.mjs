/**
 * Data-export lifecycle "upcoming" label contrast regression on dark settings.
 *
 * `.data-export-timeline-step[data-state="upcoming"]` paints `--text-muted`
 * at `--text-xs` on the dark settings card / intro surfaces, then composited
 * the whole status label at `opacity: 0.55`. Computed from the live tokens in
 * variables.css (OKLCH -> linear sRGB -> alpha composite -> WCAG luminance),
 * that dimming landed at:
 *
 *   root / dark: 2.79:1     midnight / abyss: 2.25:1
 *   forest: 2.45:1          ocean (default): 2.44:1
 *   sunset: 2.44:1          nord: 3.15:1
 *
 * All below AA's 4.5:1 for normal-size text (--text-xs). The ink itself clears
 * 5.00-6.83:1 at full opacity on both candidate surfaces (--bg-secondary and
 * --bg-elevated), so the fix removes the alpha dimming instead of changing the
 * palette. The done/current siblings still carry their state via their
 * coloured backgrounds, border and font-weight, so no cue is lost.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settingsCss = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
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

/** The CSS text for one theme block (or the root palette when t is null). */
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

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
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
/** Alpha-composite the ink over the surface in sRGB, then measure contrast. */
function dimmedContrast(ink, surface, alpha) {
    const fg = oklchToLinearRgb(ink).map(linearToSrgb);
    const bg = oklchToLinearRgb(surface).map(linearToSrgb);
    const mixed = fg.map((v, i) => srgbToLinear(v * alpha + bg[i] * (1 - alpha)));
    return contrastLin(mixed, bg.map(srgbToLinear));
}

const DARK_THEMES = [null, 'dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-secondary', '--bg-elevated'];

test('upcoming export-step label keeps muted ink and no longer dims itself', () => {
    const step = blockFor(settingsCss, '.data-export-timeline-step');
    assert.match(step, /font-size:\s*var\(--text-xs\)\s*;/, 'normal-size text, so the 4.5:1 AA floor applies');
    assert.match(step, /color:\s*var\(--text-muted,/, 'de-emphasis must come from the muted token');
    const upcoming = blockFor(settingsCss, '.data-export-timeline-step[data-state="upcoming"]');
    assert.doesNotMatch(upcoming, /\bopacity\s*:/, 'no opacity dimming: it pushed the label below AA');
});

test('the settings surfaces and ink resolve to OKLCH tokens in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        for (const surface of SURFACES) {
            assert.match(resolveToken(theme, surface), /^oklch\(/, `${theme ?? 'root'} surface ${surface}`);
        }
        assert.match(resolveToken(theme, '--text-muted'), /^oklch\(/, `${theme ?? 'root'} ink`);
    }
});

test('the old 0.55-dimmed muted ink failed AA on the settings surfaces', () => {
    for (const theme of DARK_THEMES) {
        const ink = parseOklch(resolveToken(theme, '--text-muted'));
        for (const surface of SURFACES) {
            const bg = parseOklch(resolveToken(theme, surface));
            const before = dimmedContrast(ink, bg, 0.55);
            assert.ok(before < 4.5, `${theme ?? 'root'} on ${surface}: dimmed label was ${before.toFixed(2)}:1 (expected < 4.5)`);
        }
    }
    const oceanBefore = dimmedContrast(
        parseOklch(resolveToken('ocean', '--text-muted')),
        parseOklch(resolveToken('ocean', '--bg-secondary')),
        0.55,
    );
    assert.ok(oceanBefore < 3.0, `default ocean label was ${oceanBefore.toFixed(2)}:1`);
});

test('undimmed --text-muted clears AA on the settings surfaces in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        const ink = parseOklch(resolveToken(theme, '--text-muted'));
        for (const surface of SURFACES) {
            const bg = parseOklch(resolveToken(theme, surface));
            const after = contrast(ink, bg);
            assert.ok(after >= 4.5, `${theme ?? 'root'} on ${surface}: label ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
});
