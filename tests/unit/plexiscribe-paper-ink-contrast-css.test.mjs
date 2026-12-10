/**
 * PlexiScribe paper ink contrast regression.
 *
 * `.plexiscribe-editor` and `.plexiscribe-notes-section` are paper-white
 * sheets by convention (see the editor comment in plexiscribe.css), but their
 * ink used the app's surface tokens:
 *
 *   background: var(--color-primary-contrast, #fff);  // resolves to BLACK
 *   color: var(--bg-tertiary);                        // dark in dark themes
 *
 * --color-primary-contrast is the black label ink for accent fills, so the
 * "paper" was black in every theme, and --bg-tertiary is near-black in the
 * dark themes: 1.03:1 in midnight/abyss and 1.14:1 in the default dark theme,
 * far below WCAG AA. The 100%-lightness fallback never applied because the
 * token is declared.
 *
 * The fix declares a fixed paper palette on `.plexiscribe-editor-wrap` and
 * paints both sheets with it. Ratios are computed from the live token
 * declarations (OKLCH -> linear sRGB -> WCAG luminance) rather than
 * hard-coded, so token drift that breaks AA fails this test.
 *
 * Scalar CSS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const needle = `${selector} {`;
    const idx = plain.indexOf(needle);
    assert.notEqual(idx, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', idx);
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

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*\)/);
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
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function contrast(a, b) {
    const la = luminance(oklchToLinearRgb(a));
    const lb = luminance(oklchToLinearRgb(b));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The local paper palette declared on the editor wrap. */
const wrap = blockFor(css, '.plexiscribe-editor-wrap');
function palette(name) {
    const m = wrap.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `missing paper palette token: ${name}`);
    return m[1].trim();
}
const paper = parseOklch(palette('--scribe-paper'));

/** Resolve a palette colour that may be a color-mix with black. */
function paletteColor(name) {
    const raw = palette(name);
    const direct = raw.match(/^oklch\(/);
    if (direct) return parseOklch(raw);
    const mix = raw.match(/^color-mix\(\s*in oklch,\s*var\((--[a-z0-9-]+)\),\s*black\s+([\d.]+)%\s*\)$/);
    assert.ok(mix, `unsupported paper palette value: ${raw}`);
    const keep = 1 - Number(mix[2]) / 100;
    return { token: mix[1], keep };
}

function mixedColor(theme, name) {
    const resolved = paletteColor(name);
    if (!resolved.token) return resolved;
    const base = parseOklch(resolveToken(theme, resolved.token));
    return { L: base.L * resolved.keep, C: base.C * resolved.keep, h: base.h };
}

test('the editor and notes sheets paint paper, not the accent label ink', () => {
    for (const selector of ['.plexiscribe-editor', '.plexiscribe-notes-section']) {
        const block = blockFor(css, selector);
        assert.match(block, /background:\s*var\(--scribe-paper/,
            `${selector} must paint the paper surface`);
        assert.match(block, /color:\s*var\(--scribe-ink/,
            `${selector} must use the paper ink`);
        assert.doesNotMatch(block, /--color-primary-contrast/,
            `${selector} must not use the accent label ink as a surface`);
        assert.doesNotMatch(block, /color:\s*var\(--bg-/,
            `${selector} must not use an app surface token as ink`);
    }
});

test('paper ink and muted ink clear AA on the paper in every theme', () => {
    for (const name of ['--scribe-ink', '--scribe-ink-strong', '--scribe-ink-muted']) {
        const ratio = contrast(paper, mixedColor(null, name));
        assert.ok(ratio >= 4.5,
            `${name} on paper: ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
    }
    assert.ok(contrast(paper, parseOklch(palette('--scribe-rule'))) >= 3,
        'the paper rule must stay a visible 3:1 boundary');
});

test('link and danger inks clear AA on the paper in every theme', () => {
    for (const theme of THEMES) {
        for (const name of ['--scribe-link', '--scribe-link-hover', '--scribe-danger']) {
            const ratio = contrast(paper, mixedColor(theme, name));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} ${name} on paper: ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
});

test('paper headings use the paper palette instead of theme surface ink', () => {
    for (const selector of [
        '.plexiscribe-editor h1',
        '.plexiscribe-editor h2',
        '.plexiscribe-editor h3',
        '.plexiscribe-editor h4',
        '.plexiscribe-notes-heading',
    ]) {
        const block = blockFor(css, selector);
        assert.match(block, /color:\s*var\(--scribe-ink/,
            `${selector} must use the paper ink`);
        assert.doesNotMatch(block, /color:\s*var\(--(?:bg|text)-/,
            `${selector} must not use an app surface/text token as ink`);
    }
});
