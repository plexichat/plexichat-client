/**
 * PlexiSum chart-wizard active step-chip ink contrast regression (light theme).
 *
 * `panels-features.js` renders each wizard step as a
 * `.plexisum-wizard-step-chip`; the current step gets `.is-active`. That class
 * paints its 12px/600 label with `color: var(--accent)` -- the raw accent
 * *fill* token -- inside `.plexisum-dialog`, whose surface is
 * `var(--bg-elevated)` (opaque white in the light theme). From the live tokens
 * the bright mint fill lands at ~1.86:1 on that white dialog -- far below
 * WCAG AA's 4.5:1 small-text floor (and ~1.5:1 on the light `--bg-tertiary`
 * panel surfaces the wizard also sits in).
 *
 * `--accent-ink` is the token's declared "accent used as *ink*" counterpart:
 * dark themes alias it to `--accent` unchanged, the light theme deepens it
 * with color-mix so small text clears AA. The fix switches only this chip's
 * label ink; its accent border, geometry, the JS render path and every other
 * wizard state are left untouched.
 *
 * Distinct surface from the already-fixed PlexiSum/PlexiSuite ink surfaces:
 * hidden sheet tab, resolved comment, presence chip, filtered column header,
 * format button, context-menu hover, outline row, breadcrumb, workspace app
 * chip, suite rail and active PlexiStash tabs/views. None of those selectors
 * cover the chart/pivot wizard step chip.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plexisumCss = readFileSync(new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const featuresJs = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/panels-features.js', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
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
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function plainBg(theme, surface) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, surface)));
}
function contrast(ink, bgLin) { return contrastLin(oklchToLinearRgb(ink), bgLin); }

const SELECTOR = '.plexisum-wizard-step-chip.is-active';
const LIGHT_SURFACES = ['--bg-elevated', '--bg-primary', '--bg-secondary', '--bg-tertiary'];
const THEMES = [null, 'dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const block = blockFor(plexisumCss, SELECTOR);

test('active wizard step chip is live 12px/600 text inside the PlexiSum dialog', () => {
    assert.match(featuresJs, /chip\.className = `plexisum-wizard-step-chip\$\{index === step \? ' is-active' : ''\}/
        || /plexisum-wizard-step-chip[^'"]*is-active/,
        'the wizard renderer marks the current step with .is-active');
    assert.match(block, /font-weight:\s*600\s*;/, 'the chip label keeps its semibold weight');
    assert.match(block, /border-color:\s*var\(--accent\)\s*;/, 'the accent border cue is preserved by this fix');
});

test('raw --accent fill ink failed AA on the light wizard surfaces', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const ratio = contrast(rawInk, plainBg('light', surface));
        assert.ok(ratio < 4.5,
            `light ${surface}: raw fill ink was ${ratio.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('active wizard step chip uses the theme-aware accent-ink token', () => {
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
        `${SELECTOR} must use the accent-text token for its label ink`);
    assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on light PlexiSum surfaces');
});

test('accent-ink clears AA on every light wizard surface', () => {
    for (const surface of LIGHT_SURFACES) {
        const ratio = contrast(accentInk('light'), plainBg('light', surface));
        assert.ok(ratio >= 4.5,
            `light ${surface}: wizard step ink was ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
    }
});

test('dark themes keep accent-ink as the unchanged --accent alias', () => {
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const ratio = contrast(accentInk(theme), plainBg(theme, '--bg-primary'));
        assert.ok(ratio >= 4.5,
            `${theme ?? 'root'} on --bg-primary: wizard step ink was ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
