/**
 * Icon-button danger ink contrast regression.
 *
 * `.icon-btn.danger` (the server-settings Roles Delete trash,
 * `server-roles.js`) inked its glyph with `--error`. That ink clears AA
 * on the flat theme surfaces, but the button does not rest on a flat
 * surface alone: its own `:hover` rule paints
 * `color-mix(in srgb, var(--error) 12%, transparent)` over the host
 * surface, and on that tint `--error` fell to ~4.45:1 over
 * `--bg-elevated` and ~4.08:1 over `--bg-hover` in the nord theme --
 * below WCAG AA's 4.5:1. Sibling glyphs in the same file
 * (`.btn-decline`, `.voice-btn`) are already held to the 4.5:1 floor,
 * and the label-bearing twins of this treatment (context-menu danger
 * rows, ghost danger button) were already moved to `--danger-hover`
 * for the identical tint failure; this icon button never picked it up.
 *
 * The fix inks the glyph (at rest and on hover) with `--danger-hover`,
 * the stronger danger tone every theme already declares, and leaves
 * the 12% hover tint itself on `--error`. `--danger-hover` clears
 * 4.5:1 on every flat surface and on the hover tint over every flat
 * surface, in every theme.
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
const serversCss = read('../../src/css/features/servers.css');
const variablesCss = read('../../src/css/base/variables.css');
const rolesJs = read('../../src/js/modules/servers/parts/server-roles.js');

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

function errorTintLin(theme, surface) {
    const tint = linearToSrgb(tokenLin(theme, '--error'));
    const base = linearToSrgb(tokenLin(theme, surface));
    const mixed = tint.map((v, i) => v * 0.12 + base[i] * 0.88);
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

test('danger icon button is live on the roles Delete trash', () => {
    assert.match(rolesJs, /class="icon-btn delete-role-btn danger"/,
        'server-roles.js renders the Delete trash with the danger modifier');
});

test('danger icon ink uses --danger-hover; the 12% error hover tint is unchanged', () => {
    assert.match(blockFor(buttonsCss, '.icon-btn.danger'),
        /color:\s*var\(--danger-hover\)\s*;/,
        'resting glyph ink is the stronger danger-hover tone');
    const hover = blockFor(buttonsCss, '.icon-btn.danger:hover');
    assert.match(hover, /color:\s*var\(--danger-hover\)\s*;/,
        'hover glyph ink stays --danger-hover');
    assert.match(hover, /background:\s*color-mix\(in srgb,\s*var\(--error\)\s+12%,\s*transparent\)\s*;/,
        'the 12% error hover tint itself is unchanged');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old --error ink fell below AA on the nord hover tint (non-vacuity)', () => {
    const onElevated = contrastLin(tokenLin('nord', '--error'), errorTintLin('nord', '--bg-elevated'));
    assert.ok(onElevated < 4.5,
        `expected old --error ink to fail AA on the nord elevated tint, got ${onElevated.toFixed(2)}:1`);
    const onHover = contrastLin(tokenLin('nord', '--error'), errorTintLin('nord', '--bg-hover'));
    assert.ok(onHover < 4.5,
        `expected old --error ink to fail AA on the nord hover tint, got ${onHover.toFixed(2)}:1`);
});

test('--danger-hover ink clears AA on every flat surface in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, tokenLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --danger-hover on ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});

test('the emoji/sticker delete-emoji sibling uses the same AA token pair', () => {
    // `.delete-emoji-btn` (servers.css) is the other trash-only icon button
    // on the identical 12% error hover tint; it was left on --error ink
    // after .icon-btn.danger moved to --danger-hover. Pin it to the same
    // pair so the computed AA coverage above (which is token-level: same
    // ink, same tint, same flat surfaces) actually applies to it. The
    // combined selector lists mean blockFor() on a single selector cannot
    // match, so collect every delete-emoji-btn rule body instead.
    const plain = serversCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const deleteBodies = [];
    for (const match of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (/\.delete-emoji-btn(?::hover|:focus-visible)?\s*(?:,|$)/.test(match[1])
            || /.delete-emoji-btn/.test(match[1])) {
            deleteBodies.push(match[2]);
        }
    }
    const joined = deleteBodies.join('\n');
    assert.ok(deleteBodies.length >= 3, 'expected rest/hover/focus delete-emoji rules');
    assert.match(joined, /background:\s*color-mix\(in srgb,\s*var\(--error\)\s+12%,\s*transparent\)\s*;/,
        'delete-emoji hover keeps the 12% error tint');
    assert.doesNotMatch(joined, /color:\s*var\(--error\)\s*;/,
        'no delete-emoji rule may ink with --error (fails AA on that tint in nord)');
    assert.ok((joined.match(/color:\s*var\(--danger-hover\)\s*;/g) ?? []).length >= 2,
        'delete-emoji rest and hover ink are both --danger-hover');
});

test('--danger-hover ink clears AA on the 12% hover tint over every surface in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, errorTintLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --danger-hover on 12% error tint over ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});
