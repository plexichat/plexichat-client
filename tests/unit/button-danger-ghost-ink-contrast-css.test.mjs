/**
 * Ghost/secondary danger-button ink contrast regression.
 *
 * `.btn.plexisuite-danger` / `.btn-danger.btn-secondary` /
 * `.btn-danger.btn-ghost` render destructive *labels* ("Delete" in the
 * artifact workspace header, rendered by workspace-header.js as
 * `btn btn-secondary plexisuite-danger`) in `--color-danger` at the `.btn`
 * size of 14px (--text-sm, weight 500) -- normal text held to WCAG AA
 * 4.5:1. That ink clears AA on the flat theme surfaces, but the button
 * does not rest on a flat surface alone: its own `:hover` rule paints
 * `color-mix(in srgb, var(--color-danger) 14%, transparent)` over the host
 * surface, and on that tint over `--bg-elevated` (the modal surface these
 * buttons live on) `--danger` fell to ~4.28:1 in the nord theme -- below
 * AA, the same failure the context-menu danger rows had after their
 * --danger-hover fix, which this button never picked up.
 *
 * The fix inks the label with `--color-danger-hover` (alias of
 * `--danger-hover`, the stronger danger tone every theme declares) and
 * leaves the border and the hover tint on `--color-danger`. The stronger
 * ink clears 4.5:1 on every flat surface and on the 14% hover tint over
 * every flat surface, in every theme. The solid `.btn-danger` fill button
 * is untouched (see button-danger-contrast.test.mjs).
 *
 * Ratios are computed from the live tokens in variables.css
 * (OKLCH -> sRGB mix -> linear sRGB -> WCAG luminance), not hard-coded,
 * so future token drift fails here. Scalar assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const buttonsCss = read('../../src/css/components/buttons.css');
const variablesCss = read('../../src/css/base/variables.css');
const workspaceHeaderJs = read('../../src/js/suite/shared/workspace-header.js');
const artifactWorkspaceJs = read('../../src/js/suite/shared/artifact-workspace.js');

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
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

/** Resolve a token in a theme, following var() aliases and falling back to :root. */
function resolveToken(theme, name) {
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
    const readToken = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = readToken(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = readToken(inner[1]);
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.2914855480 * b;
    return [
        4.0767416621 * l ** 3 - 3.3077115913 * m ** 3 + 0.2309699292 * s ** 3,
        -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 + 0.3413193965 * s ** 3,
        -0.0041960863 * l ** 3 + 2.6097574011 * m ** 3 + 1.7076147010 * s ** 3,
    ];
}

function linearToSrgb(lin) {
    return lin.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
}
function srgbToLinear(srgb) {
    return srgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}

/**
 * The button's hover surface: `color-mix(in srgb, var(--danger) 14%,
 * transparent)` over an opaque flat theme surface. srgb interpolation
 * mixes the gamma-encoded channels.
 */
function hoverTintLin(theme, surface) {
    const tint = linearToSrgb(tokenLin(theme, '--danger'));
    const base = linearToSrgb(tokenLin(theme, surface));
    const mixed = tint.map((v, i) => v * 0.14 + base[i] * 0.86);
    return srgbToLinear(mixed);
}

/** Declaration body of the first `selector { ... }` rule (brace-balanced). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const at = plain.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for: ${selector}`);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];

test('ghost danger buttons are live labelled buttons at 14px text', () => {
    assert.match(workspaceHeaderJs, /`btn btn-secondary\$\{action\.className \? ` \$\{action\.className\}` : ''\}`/,
        'workspace header renders actions as .btn buttons carrying the action className');
    assert.match(artifactWorkspaceJs, /label: 'Delete',[\s\S]{0,120}className: 'plexisuite-danger'/,
        'the artifact Delete action carries plexisuite-danger with a text label');
    const btn = blockFor(buttonsCss, '.btn');
    assert.match(btn, /font-size:\s*var\(--text-sm\)\s*;/,
        '.btn labels are 14px normal text (--text-sm), so the 4.5:1 floor applies');
});

test('ghost danger label uses --color-danger-hover ink; border and tint stay --color-danger', () => {
    const base = blockFor(buttonsCss, '.btn-danger.btn-ghost');
    assert.match(base, /background:\s*transparent\s*;/);
    assert.match(base, /border:\s*1px solid var\(--color-danger\)\s*;/, 'border keeps --color-danger');
    assert.match(base, /color:\s*var\(--color-danger-hover\)\s*;/,
        'label ink is the stronger danger-hover tone');
    const hover = blockFor(buttonsCss, '.btn-danger.btn-ghost:hover:not(:disabled)');
    assert.match(hover, /background:\s*color-mix\(in srgb,\s*var\(--color-danger\) 14%,\s*transparent\)\s*;/,
        'hover tint itself is unchanged');
    assert.match(hover, /border-color:\s*var\(--color-danger\)\s*;/);
});

test('the old --danger ink fell below AA on the hover tint over --bg-elevated in nord', () => {
    const before = contrastLin(tokenLin('nord', '--danger'), hoverTintLin('nord', '--bg-elevated'));
    assert.ok(before < 4.5, `expected old --danger ink to fail AA on the nord hover tint, got ${before.toFixed(2)}:1`);
});

test('--color-danger-hover ink clears AA on every flat surface in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--color-danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, tokenLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --color-danger-hover on ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});

test('--color-danger-hover ink clears AA on the 14% hover tint over every surface in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--color-danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, hoverTintLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --color-danger-hover on 14% tint over ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});
