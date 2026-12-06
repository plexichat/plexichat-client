/**
 * Friend-request action button contrast regression.
 *
 * The accept/decline buttons in the incoming friend-request list (rendered by
 * src/js/friends/lists/requests.js as `.btn-accept` / `.btn-decline` inside
 * `.friend-actions`) paint a 14px `--text-sm` Phosphor glyph on a solid
 * semantic fill. They used to paint it with literal `white` in *both*
 * buttons.css and the higher-specificity `.friend-actions` overrides in
 * friends.css. Computed from the live tokens:
 *
 *   white on --success (dark themes) = ~2.15:1  — fails AA's 4.5:1 text and 3:1 non-text floors
 *   white on --error   (dark themes) = ~3.43:1  — fails AA's 4.5:1 for text
 *
 * The fix switches the label to the theme-aware page ink `--bg-primary`
 * (the same token `.btn-danger` uses). It is near-black on the light semantic
 * fills of the dark themes and near-white on the darkened fills of the light
 * theme, so it clears AA in every theme while the fills stay untouched. A
 * constant black would *not* work: on the light theme's darkened fills it
 * drops to ~1.7:1, which is why the theme-aware token is required.
 *
 * Ratios are computed from variables.css (OKLCH -> linear sRGB -> WCAG
 * luminance), not hard-coded, so future token drift fails here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const buttonsCss = readFileSync(new URL('../../src/css/components/buttons.css', import.meta.url), 'utf8');
const friendsCss = readFileSync(new URL('../../src/css/features/friends.css', import.meta.url), 'utf8');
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
const white = { L: 1, C: 0, h: 0 }; // the `white` keyword
const black = { L: 0, C: 0, h: 0 }; // constant black (the wrong fix for light theme)
const controls = [
    { name: 'accept', fillToken: '--success', selectors: ['.btn-accept', '.friend-actions .btn-accept'] },
    { name: 'decline', fillToken: '--error', selectors: ['.btn-decline', '.friend-actions .btn-decline'] },
];

/** Declaration block for an exact selector line (comments stripped).
 *  Line-anchored so a selector that is the second item of a comma group
 *  (e.g. `.btn-accept,\n.btn-decline {`) is not mistaken for its own rule. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        const block = plain.slice(open + 1, close);
        if (/background\s*:/.test(block)) return block; // the variant rule, not the shared sizing rule
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('white friend-action labels failed AA on the dark-theme fills', () => {
    for (const { name, fillToken } of controls) {
        for (const theme of themes.filter((t) => t !== 'light')) {
            const fill = parseOklch(resolveToken(theme, fillToken));
            const before = contrast(white, fill);
            assert.ok(before < 4.5, `expected old white ${name} label to fail AA in ${theme ?? 'root'}: ${before.toFixed(2)}:1`);
        }
    }
    // The accept glyph failed even the 3:1 non-text floor.
    const successFill = parseOklch(resolveToken('dark', '--success'));
    assert.ok(contrast(white, successFill) < 3, 'white accept glyph should fail the 3:1 non-text floor');
});

test('both stylesheets use theme-aware ink and keep their semantic fills', () => {
    for (const { selectors, fillToken } of controls) {
        // Base rule in buttons.css and higher-specificity override in friends.css.
        for (const selector of selectors) {
            const css = selector.startsWith('.friend-actions') ? friendsCss : buttonsCss;
            const block = blockFor(css, selector);
            assert.match(block, /color:\s*var\(--bg-primary\)\s*;/);
            assert.doesNotMatch(block, /color:\s*(white|#fff|#ffffff)\s*;/);
            assert.match(block, new RegExp(`background:\\s*var\\(${fillToken}\\)\\s*;`));
        }
    }
});

test('theme-aware page ink clears AA on every friend-action fill in every theme', () => {
    for (const { name, fillToken } of controls) {
        for (const theme of themes) {
            const ink = parseOklch(resolveToken(theme, '--bg-primary'));
            const fill = parseOklch(resolveToken(theme, fillToken));
            const after = contrast(ink, fill);
            assert.ok(after >= 4.5, `${name} label contrast failed AA in ${theme ?? 'root'}: ${after.toFixed(2)}:1`);
        }
    }
});

test('constant black would still fail AA on the light-theme fills', () => {
    // Documents why --bg-primary (not a literal black) is the correct fix.
    for (const { name, fillToken } of controls) {
        const fill = parseOklch(resolveToken('light', fillToken));
        assert.ok(contrast(black, fill) < 4.5, `black ${name} label should fail AA in light theme`);
    }
});
