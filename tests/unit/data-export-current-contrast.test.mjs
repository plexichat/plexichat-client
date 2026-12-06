/**
 * Data-export "current" step contrast regression.
 *
 * `.data-export-timeline-step[data-state="current"]` is the active pill in the
 * account data-export progress timeline (rendered by
 * src/js/settings/account/data-export.js with a text label and aria-current).
 * It is a 12px (--text-xs) label on a solid --accent fill, but it painted that
 * label with literal `#fff`. Computed from the live tokens in variables.css
 * (OKLCH -> linear sRGB -> WCAG luminance), white lands at 1.84-3.56:1 across
 * the nine themes — below AA's 4.5:1 for normal-size text.
 *
 * The fix switches the ink to --color-primary-contrast, the design system's
 * label-on-accent token already used by the bookmark icon and accent-filled
 * avatar initials. It clears AA in every theme (5.91-11.38:1) while the accent
 * fill stays untouched. Ratios are computed from variables.css, not hard-coded,
 * so token drift that breaks AA fails this test.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settingsCss = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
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

function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const themes = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const white = { L: 1, C: 0, h: 0 }; // the literal `#fff` keyword
const selector = '.data-export-timeline-step[data-state="current"]';

test('current export step is normal-size text on an accent fill', () => {
    assert.match(blockFor(settingsCss, '.data-export-timeline-step'),
        /font-size:\s*var\(--text-xs\)\s*;/, 'the 4.5:1 AA floor applies');
    assert.match(blockFor(settingsCss, selector), /background:\s*var\(--accent/,
        'the accent fill is untouched');
});

test('the old literal white ink failed AA on the accent fill in every theme', () => {
    for (const theme of themes) {
        const fill = parseOklch(resolveToken(theme, '--accent'));
        const before = contrast(white, fill);
        assert.ok(before < 4.5,
            `expected old #fff ink to fail AA in ${theme ?? 'root'}: ${before.toFixed(2)}:1`);
    }
    assert.doesNotMatch(blockFor(settingsCss, selector),
        /color:\s*(?:#fff|#ffffff|white)\s*;/, 'no literal white ink remains');
});

test('the current step uses the label-on-accent token', () => {
    const block = blockFor(settingsCss, selector);
    assert.match(block, /color:\s*var\(--color-primary-contrast\)\s*;/,
        `${selector} must use --color-primary-contrast`);
});

test('label-on-accent ink clears AA on the accent fill in every theme', () => {
    for (const theme of themes) {
        const ink = parseOklch(resolveToken(theme, '--color-primary-contrast'));
        const fill = parseOklch(resolveToken(theme, '--accent'));
        const after = contrast(ink, fill);
        assert.ok(after >= 4.5,
            `current export-step contrast failed AA in ${theme ?? 'root'}: ${after.toFixed(2)}:1`);
    }
});
