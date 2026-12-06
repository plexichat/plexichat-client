/**
 * Theme-next scrollbar-thumb contrast guard.
 *
 * `body.theme-next ::-webkit-scrollbar-thumb` painted `--bg-hover`, a hover
 * surface tint rather than an ink. The track is transparent, so the thumb is
 * read against whatever surface scrolls underneath: `--bg-hover` sits at
 * 1.08:1 on `--bg-primary` in midnight/abyss, 1.24:1 in dark and 1.40:1 in
 * the light theme (oklch 86% on a 97% page) -- far below WCAG 2.2 SC 1.4.11's
 * 3:1 floor for a non-text UI component, i.e. the scrollbar was effectively
 * invisible. It now uses `--text-muted` (hover: `--text-secondary`).
 *
 * The ratios are computed from the token values in variables.css, not
 * hard-coded, so token drift that re-breaks the thumb fails this test.
 * Scalar CSS-text assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nextCss = readFileSync(
    new URL('../../src/css/themes/next.css', import.meta.url),
    'utf8',
);
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** Raw declaration value of a token in the default :root palette. */
function token(name) {
    const m = variablesCss.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `missing token: ${name}`);
    return m[1].trim();
}

/** Raw declaration value of a token in a named theme block (falls back to :root). */
function themeToken(theme, name) {
    const block = variablesCss.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`));
    assert.ok(block, `missing theme block: ${theme}`);
    const m = block[1].match(new RegExp(`${name}:\\s*([^;]+);`));
    return m ? m[1].trim() : token(name);
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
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

/** WCAG relative luminance of an OKLCH colour (linear RGB, no gamma). */
function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Declaration block for an exact selector prelude (comments stripped). */
function ruleFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

const thumb = ruleFor(nextCss, 'body.theme-next ::-webkit-scrollbar-thumb');
const hover = ruleFor(nextCss, 'body.theme-next ::-webkit-scrollbar-thumb:hover');
const track = ruleFor(nextCss, 'body.theme-next ::-webkit-scrollbar-track');

test('the scrollbar track stays transparent so the thumb is read against the surface', () => {
    assert.match(track, /background:\s*transparent\s*;/);
});

test('the thumb uses an ink token, not the hover surface tint', () => {
    assert.match(thumb, /background:\s*var\(--text-muted\)\s*;/);
    assert.doesNotMatch(thumb, /var\(--bg-hover\)/);
});

test('the hover thumb steps up to a stronger ink instead of reusing the resting one', () => {
    assert.match(hover, /background:\s*var\(--text-secondary\)\s*;/);
    assert.doesNotMatch(hover, /var\(--text-muted\)/);
});

test('the previous --bg-hover thumb failed 3:1 on every theme surface', () => {
    for (const theme of THEMES) {
        const ratio = contrast(
            parseOklch(themeToken(theme, '--bg-hover')),
            parseOklch(themeToken(theme, '--bg-primary')),
        );
        assert.ok(ratio < 3, `${theme}: expected the old tint to fail 3:1, got ${ratio.toFixed(2)}:1`);
    }
});

test('the resting thumb clears 3:1 on every theme primary and secondary surface', () => {
    for (const theme of THEMES) {
        const ink = parseOklch(themeToken(theme, '--text-muted'));
        for (const surface of ['--bg-primary', '--bg-secondary']) {
            const ratio = contrast(ink, parseOklch(themeToken(theme, surface)));
            assert.ok(
                ratio >= 3,
                `${theme} ${surface}: scrollbar thumb must meet 3:1, got ${ratio.toFixed(2)}:1`,
            );
        }
    }
});

test('the hover thumb clears 3:1 on every theme primary surface', () => {
    for (const theme of THEMES) {
        const ink = parseOklch(themeToken(theme, '--text-secondary'));
        const ratio = contrast(ink, parseOklch(themeToken(theme, '--bg-primary')));
        assert.ok(ratio >= 3, `${theme}: hover thumb must meet 3:1, got ${ratio.toFixed(2)}:1`);
    }
});
