/**
 * PlexiSum hidden sheet-tab label contrast regression (WCAG 1.4.3).
 *
 * `.plexisum-sheet-tab` paints real text -- the sheet name -- in
 * `--text-secondary` on `--bg-secondary` (both set in suite/plexisum.css).
 * The `.plexisum-sheet-tab.is-hidden` modifier in suite/plexisum-univer.css
 * then composited the entire label at `opacity: 0.55`, pulling the sheet
 * name down to 2.91-4.00:1 across the dark themes -- below AA's 4.5:1 for
 * normal-size text (--text-sm). The ink itself clears 7.61-10.53:1 at full
 * opacity, so the fix drops the alpha dimming and keeps `font-style:
 * italic` as the de-emphasis cue.
 *
 * Scalar CSS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const univerCss = readFileSync(new URL('../../src/css/suite/plexisum-univer.css', import.meta.url), 'utf8');
const sheetCss = readFileSync(new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Body of the first rule whose selector text starts with `prefix` (comments stripped). */
function ruleAfter(css, prefix) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const idx = plain.indexOf(prefix);
    assert.notEqual(idx, -1, `missing selector: ${prefix}`);
    const open = plain.indexOf('{', idx);
    assert.notEqual(open, -1, `missing rule body: ${prefix}`);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block: ${prefix}`);
}

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** CSS text for one theme block (or the root palette when t is null). */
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

test('hidden sheet tab drops alpha dimming but keeps the italic cue', () => {
    const hidden = ruleAfter(univerCss, '.plexisum-sheet-tab.is-hidden');
    assert.match(hidden, /font-style:\s*italic\s*;/, 'italic remains the de-emphasis cue');
    assert.doesNotMatch(hidden, /\bopacity\s*:/, 'no opacity dimming: it dragged the label below AA');
});

test('sheet-tab ink and surface are token-backed OKLCH in every dark theme', () => {
    const base = ruleAfter(sheetCss, '.plexisum-sheet-tab,');
    assert.match(base, /color:\s*var\(--text-secondary\)\s*;/, 'label ink must use the token');
    assert.match(base, /background:\s*var\(--bg-secondary\)\s*;/, 'dark surface must use the token');
    for (const theme of DARK_THEMES) {
        assert.match(resolveToken(theme, '--bg-secondary'), /^oklch\(/, `${theme ?? 'root'} surface`);
        assert.match(resolveToken(theme, '--text-secondary'), /^oklch\(/, `${theme ?? 'root'} ink`);
    }
});

test('the old 0.55-dimmed sheet label failed AA on every dark surface', () => {
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--text-secondary'));
        const before = dimmedContrast(ink, surface, 0.55);
        assert.ok(before < 4.5, `${theme ?? 'root'}: dimmed sheet label was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('the token pair clears AA at full opacity in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--text-secondary'));
        const after = contrast(ink, surface);
        assert.ok(after >= 4.5, `${theme ?? 'root'}: sheet label was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
