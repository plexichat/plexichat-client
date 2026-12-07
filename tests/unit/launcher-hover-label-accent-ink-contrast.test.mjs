/**
 * Launcher hover-label ink contrast regression (light theme).
 *
 * `.plexisuite-bulk-btn` (the Move / Share / Tag / Export … labels in the
 * launcher bulk bar, rendered by bulk-actions.js) and `.plexisuite-import-action`
 * ("Open a .plexisum file from this device", rendered by domain-items.js) paint
 * their hover label with `color: var(--accent)`. `--accent` is a *fill* token:
 * in the light theme it stays a bright teal, and on the light surface it
 * computes to ~1.85:1 from the live tokens (OKLCH -> linear sRGB -> WCAG
 * luminance), far below AA's 4.5:1 for these 12-14px labels.
 *
 * `--accent-ink` is the declared "accent used as ink" counterpart: dark themes
 * alias it to --accent unchanged, the light theme deepens it with color-mix so
 * small text clears AA. The fix switches only the two hover ink declarations;
 * the surfaces, the accent borders and the render paths are untouched.
 * Ratios come from the live token declarations, not hard-coded values.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/suite/launcher.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const bulkJs = readFileSync(new URL('../../src/js/suite/launcher/bulk-actions.js', import.meta.url), 'utf8');
const domainJs = readFileSync(new URL('../../src/js/suite/launcher/domain-items.js', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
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
    const sections = [themeSection(theme), themeSection(null)];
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

/** The accent-text token: plain OKLCH alias, or the light-theme color-mix. */
function accentInk(theme) {
    const raw = resolveToken(theme, '--accent-ink');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected accent-ink mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const accent = parseOklch(resolveToken(theme, '--accent'));
    return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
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
const luminance = (lin) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
function contrast(ink, surface) {
    const la = luminance(oklchToLinearRgb(ink));
    const lb = luminance(oklchToLinearRgb(surface));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const BULK = '.plexisuite-bulk-btn:hover';
const IMPORT = '.plexisuite-import-action:hover';

test('hover labels are real launcher text rendered by the JS', () => {
    assert.match(bulkJs, /document\.createTextNode\(` \$\{action\.label\}`\)/,
        'bulk-actions.js paints an action label inside .plexisuite-bulk-btn');
    assert.match(domainJs, /importRow\.className = 'plexisuite-import-action'/);
    assert.match(domainJs, /Open a \.plexisum file from this device/,
        'domain-items.js gives the import action a visible text label');
});

test('raw --accent hover ink failed AA on the light launcher surfaces', () => {
    const lightAccent = parseOklch(resolveToken('light', '--accent'));
    const bulkSurface = parseOklch(resolveToken('light', '--bg-secondary'));
    const importSurface = parseOklch(resolveToken('light', '--bg-primary'));
    const bulkRatio = contrast(lightAccent, bulkSurface);
    const importRatio = contrast(lightAccent, importSurface);
    assert.ok(bulkRatio < 4.5, `bulk label was ${bulkRatio.toFixed(2)}:1 (expected < 4.5)`);
    assert.ok(importRatio < 4.5, `import label was ${importRatio.toFixed(2)}:1 (expected < 4.5)`);
});

test('both hover labels use the theme-aware accent-ink token', () => {
    for (const selector of [BULK, IMPORT]) {
        const block = blockFor(css, selector);
        assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
            `${selector} must use the accent-text token`);
        assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent\s*\)/,
            `${selector} must not use the raw accent fill as ink`);
    }
});

test('accent-ink clears AA on both hover surfaces in every theme', () => {
    for (const theme of THEMES) {
        const ink = accentInk(theme);
        const bulkRatio = contrast(ink, parseOklch(resolveToken(theme, '--bg-secondary')));
        const importRatio = contrast(ink, parseOklch(resolveToken(theme, '--bg-primary')));
        assert.ok(bulkRatio >= 4.5,
            `${theme ?? 'root'} bulk label: ${bulkRatio.toFixed(2)}:1 (expected >= 4.5)`);
        assert.ok(importRatio >= 4.5,
            `${theme ?? 'root'} import label: ${importRatio.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
