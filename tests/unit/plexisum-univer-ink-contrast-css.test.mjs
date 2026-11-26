/**
 * Contrast guard for the PlexiSum Univer renderer ink.
 *
 * suite/plexisum-univer.css painted every piece of Univer chrome and panel
 * text with `var(--text, #e6e9f0)`. No theme declares `--text`, so the
 * near-white fallback always won. The light theme resolves
 * `--surface-elevated` to `--bg-elevated` (white), so the formula suggest
 * list, name box, history items and toolbar text landed at ~1.2:1 -- far
 * below AA's 4.5:1 for normal-size text. The same file used the undefined
 * `--surface` (dark fallback) for the sheet canvas and rename field, which
 * would have left dark ink on a dark box in the light theme once the ink was
 * themed.
 *
 * The fix points all eight ink declarations at the themed `--text-primary`
 * token and aliases `--surface` to `--bg-elevated` next to the existing
 * `--surface-elevated` alias, so ink and surface track each theme together.
 *
 * Scalar CSS/token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const univerCss = readFileSync(new URL('../../src/css/suite/plexisum-univer.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const plain = univerCss.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(css, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(css)) !== null) {
        const open = css.indexOf('{', match.index + match[0].length - 1);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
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

/** Linear sRGB channels of a #rrggbb literal. */
function hexToLinearRgb(hex) {
    const m = hex.match(/^#([0-9a-f]{6})$/i);
    assert.ok(m, `unsupported hex: ${hex}`);
    const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return [0, 2, 4].map((i) => lin(parseInt(m[1].slice(i, i + 2), 16) / 255));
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

const themes = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const FALLBACK = '#e6e9f0';
const INK_SELECTORS = [
    '.plexisum-univer-host .univer-app,\n.plexisum-univer-host .univer-container,\n.plexisum-univer-host .univer-render-canvas',
    '.plexisum-univer-host .univer-toolbar,\n.plexisum-univer-host .univer-formula-bar,\n.plexisum-univer-host .univer-sheet-bar,\n.plexisum-univer-host .univer-statusbar',
    '.plexisum-univer-host .univer-button,\n.plexisum-univer-host .univer-menu-item',
    '.plexisum-history-item',
    '.plexisum-sheet-actions:hover,\n.plexisum-sheet-actions:focus-visible',
    '.plexisum-sheet-rename',
    '.plexisum-formula-suggest-item',
    '.plexisum-name-box',
];

test('the undefined --text token and its near-white fallback are gone', () => {
    assert.doesNotMatch(plain, /var\(--text\s*,/, 'no undefined --text custom property with a fallback');
    assert.doesNotMatch(plain, /#e6e9f0/, 'no hard-coded near-white ink fallback');
});

test('all eight Univer ink declarations now use the themed primary token', () => {
    for (const selector of INK_SELECTORS) {
        const block = blockFor(plain, selector);
        assert.match(block, /color:\s*var\(--text-primary\)(?:\s*!important)?\s*;/,
            `${selector} must paint its text with --text-primary`);
    }
    assert.equal((plain.match(/color:\s*var\(--text-primary\)/g) || []).length, 8,
        'exactly eight former var(--text, ...) declarations were re-tokened');
});

test('--text stays undeclared while --text-primary exists in every theme', () => {
    assert.doesNotMatch(variablesCss, /--text\s*:/, 'no theme declares a bare --text token');
    for (const theme of themes) {
        assert.match(themeSection(theme), /--text-primary\s*:/,
            `${theme ?? 'root'} must declare --text-primary`);
    }
});

test('the old near-white fallback failed AA on the light-theme elevated surface', () => {
    const surface = parseOklch(resolveToken('light', '--surface-elevated'));
    assert.ok(surface.L >= 0.99, 'light --surface-elevated resolves to a near-white surface');
    const before = contrastLin(hexToLinearRgb(FALLBACK), oklchToLinearRgb(surface));
    assert.ok(before < 2, `old ${FALLBACK} ink was ${before.toFixed(2)}:1 on light --surface-elevated`);
});

test('--surface is aliased to --bg-elevated so the Univer canvas follows the theme', () => {
    assert.match(themeSection(null), /--surface:\s*var\(--bg-elevated\)\s*;/,
        'the undefined --surface fallback must be backed by a themed token');
    for (const theme of themes) {
        assert.match(resolveToken(theme, '--surface'), /^oklch\(/,
            `${theme ?? 'root'} --surface must resolve to a colour`);
    }
});

test('themed ink clears AA on both Univer surfaces in every theme', () => {
    for (const theme of themes) {
        const ink = parseOklch(resolveToken(theme, '--text-primary'));
        for (const token of ['--surface', '--surface-elevated']) {
            const surface = parseOklch(resolveToken(theme, token));
            const after = contrast(ink, surface);
            assert.ok(after >= 4.5,
                `${theme ?? 'root'}: --text-primary on ${token} was ${after.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
});
