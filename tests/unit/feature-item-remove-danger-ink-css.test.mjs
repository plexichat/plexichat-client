/**
 * Feature-item-remove danger icon-button ink contrast regression.
 *
 * The 28px "x" remove buttons in the bookmarks and reminders panels
 * (`#bookmarks-list .feature-item-remove`, `#reminders-list
 * .feature-item-remove`; rendered by bookmarks.js / reminders.js)
 * inked their hover glyph with the hardcoded `#ef4444` over an
 * `rgb(239 68 68 / 0.1)` hover wash. That literal is theme-blind:
 * computed from the live tokens it falls below WCAG AA's 4.5:1 on
 * 23 of 45 theme/flat-surface pairs (worst ~1.70:1 on nord
 * --bg-hover). Sibling small danger icon buttons (.icon-btn.danger,
 * .delete-emoji-btn, .plexistash-danger, .snippet-delete) already
 * moved to `--danger-hover` on a token tint for the identical
 * failure; these two never picked it up.
 *
 * The fix inks the hover glyph with `--danger-hover` over the same
 * 12% --error tint .icon-btn.danger uses, and tokenizes the border
 * to match. `--danger-hover` clears 4.5:1 on that tint over every
 * flat surface in every theme (worst ~4.71:1, nord --bg-hover).
 *
 * Ratios are computed from the live tokens in variables.css
 * (OKLCH -> sRGB mix -> linear sRGB -> WCAG luminance), not
 * hard-coded, so future token drift fails here. Scalar assertions
 * only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const bookmarksCss = read('../../src/css/features/bookmarks.css');
const remindersCss = read('../../src/css/features/reminders.css');
const variablesCss = read('../../src/css/base/variables.css');
const bookmarksJs = read('../../src/js/features/bookmarks.js');
const remindersJs = read('../../src/js/features/reminders.js');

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
function hexToLinearRgb(hex) {
    const value = hex.replace('#', '');
    assert.match(value, /^[0-9a-f]{6}$/i, `unsupported hex color: ${hex}`);
    return [0, 2, 4].map((i) => {
        const srgb = parseInt(value.slice(i, i + 2), 16) / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}
function mixLin(fgLin, alpha, bgLin) {
    const fg = linearToSrgb(fgLin);
    const bg = linearToSrgb(bgLin);
    return srgbToLinear(fg.map((v, i) => v * alpha + bg[i] * (1 - alpha)));
}
function errorTintLin(theme, surface) {
    return mixLin(tokenLin(theme, '--error'), 0.12, tokenLin(theme, surface));
}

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
const HOVER_SELECTORS = [
    ['#bookmarks-list .feature-item-remove:hover', bookmarksCss],
    ['#reminders-list .feature-item-remove:hover', remindersCss],
];

test('feature-item-remove buttons are live in bookmarks and reminders', () => {
    assert.match(bookmarksJs, /class="icon-btn feature-item-remove"[^>]*aria-label="Remove bookmark"/,
        'bookmarks.js renders the remove "x" button');
    assert.match(remindersJs, /class="icon-btn feature-item-remove"[^>]*aria-label="Dismiss reminder"/,
        'reminders.js renders the dismiss "x" button');
});

test('hover ink and tint use --danger-hover / --error tokens, not hardcoded #ef4444 literals', () => {
    for (const [selector, css] of HOVER_SELECTORS) {
        const block = blockFor(css, selector);
        assert.match(block, /color:\s*var\(--danger-hover\)\s*;/,
            `${selector} hover ink is the stronger danger-hover tone`);
        assert.match(block, /background:\s*color-mix\(in srgb,\s*var\(--error\)\s+12%,\s*transparent\)\s*;/,
            `${selector} hover wash is the 12% error token tint`);
        assert.match(block, /border-color:\s*color-mix\(in srgb,\s*var\(--error\)\s+30%,\s*transparent\)\s*;/,
            `${selector} hover border is the 30% error token tint`);
        assert.doesNotMatch(block, /#ef4444|rgb\(\s*239/,
            `${selector} must not keep the theme-blind hardcoded red literals`);
    }
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old #ef4444 ink fell below AA on its 10% wash (non-vacuity)', () => {
    const oldInk = hexToLinearRgb('#ef4444');
    const onNordHover = contrastLin(oldInk, mixLin(oldInk, 0.10, tokenLin('nord', '--bg-hover')));
    assert.ok(onNordHover < 4.5,
        `expected old #ef4444 ink to fail AA on nord --bg-hover wash, got ${onNordHover.toFixed(2)}:1`);
    const onRootHover = contrastLin(oldInk, mixLin(oldInk, 0.10, tokenLin(null, '--bg-hover')));
    assert.ok(onRootHover < 4.5,
        `expected old #ef4444 ink to fail AA on root --bg-hover wash, got ${onRootHover.toFixed(2)}:1`);
});

test('--danger-hover ink clears AA on the 12% error tint over every surface in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, errorTintLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --danger-hover on 12% error tint over ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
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
