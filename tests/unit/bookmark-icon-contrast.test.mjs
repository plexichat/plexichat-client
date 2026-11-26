/**
 * Bookmark icon contrast regression.
 *
 * `#bookmarks-list .feature-item-icon` renders a 14px (--text-sm) Phosphor
 * glyph on a solid --accent fill. It used to paint that glyph with literal
 * `#fff`. Computed from the live tokens in variables.css (OKLCH -> linear
 * sRGB -> WCAG luminance), white lands at 1.84-3.56:1 across the nine themes:
 * below AA's 4.5:1 for the 14px glyph, and below even the 3:1 non-text floor
 * in eight of them.
 *
 * The fix switches the ink to --color-primary-contrast, the design system's
 * label-on-accent token already used by .unread-count-badge and .avatar-
 * initials. It clears AA in every theme (5.91-11.38:1) while the accent fill
 * stays untouched. The tempting theme-aware --bg-primary is NOT correct on an
 * accent fill: the light theme's near-white page ink gives only 1.71:1 there.
 *
 * Ratios are computed from variables.css, not hard-coded, so token drift that
 * breaks AA fails this test. Static CSS assertions only — no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bookmarksCss = readFileSync(new URL('../../src/css/features/bookmarks.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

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

/** WCAG relative luminance of an OKLCH color (linear RGB, no gamma). */
function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const themes = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const white = { L: 1, C: 0, h: 0 }; // the `#fff` / `white` literal
const selector = '#bookmarks-list .feature-item-icon';

/** Declaration block for an exact selector (comments stripped). */
function blockFor(css, want) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${want}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${want}`);
}

test('white bookmark glyph failed AA on the accent fill', () => {
    for (const theme of themes) {
        const fill = parseOklch(resolveToken(theme, '--accent'));
        assert.ok(contrast(white, fill) < 4.5,
            `expected old #fff glyph to fail AA in ${theme ?? 'root'}: ${contrast(white, fill).toFixed(2)}:1`);
    }
    assert.doesNotMatch(blockFor(bookmarksCss, selector), /color:\s*(?:#fff|#ffffff|white)\s*;/);
});

test('bookmark icon uses the label-on-accent token and keeps its accent fill', () => {
    const block = blockFor(bookmarksCss, selector);
    assert.match(block, /color:\s*var\(--color-primary-contrast\)\s*;/, `${selector} must use --color-primary-contrast`);
    assert.match(block, /background:\s*var\(--accent\)\s*;/, `${selector} must keep its --accent fill`);
});

test('label-on-accent ink clears AA on the accent fill in every theme', () => {
    for (const theme of themes) {
        const ink = parseOklch(resolveToken(theme, '--color-primary-contrast'));
        const fill = parseOklch(resolveToken(theme, '--accent'));
        const after = contrast(ink, fill);
        assert.ok(after >= 4.5,
            `bookmark icon contrast failed AA in ${theme ?? 'root'}: ${after.toFixed(2)}:1`);
    }
});

test('--bg-primary is not a valid fix here: it fails the light theme', () => {
    const fill = parseOklch(resolveToken('light', '--accent'));
    const bgPrimary = parseOklch(resolveToken('light', '--bg-primary'));
    assert.ok(contrast(bgPrimary, fill) < 4.5,
        'near-white page ink should fail AA on the light-theme accent fill');
});
