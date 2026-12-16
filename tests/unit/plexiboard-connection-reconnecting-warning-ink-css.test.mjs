/**
 * PlexiBoard connection badge "reconnecting" warning ink contrast regression.
 *
 * Re-audit after the `.plexiboard-readonly-banner` #ffd166 -> var(--warning)
 * fix found a sibling status surface still painted with the bare pale-amber
 * literal: `.plexiboard-connection[data-connection="reconnecting"]` set
 * `color: #ffd166`. The badge (renderConnectionIndicator in presence.js)
 * sets no background of its own, so it mounts directly on the workspace
 * surfaces (--bg-primary / --bg-secondary / --bg-tertiary); in the light
 * theme the old ink measured ~1.2-1.4:1 there, so the "Reconnecting…"
 * status read as blank -- the same hardcoded-warning-ink pattern.
 *
 * The fix inks that state with `--warning`, the warning tone every theme
 * declares; it clears AA on those plain surfaces in every theme. Ratios
 * are computed from the live tokens in variables.css (OKLCH -> linear
 * sRGB -> WCAG luminance), not hard-coded, so future token drift fails
 * here. Scalar CSS/JS-token + numeric assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const artifactsCss = read('../../src/css/features/artifacts.css');
const presenceJs = read('../../src/js/suite/apps/plexiboard/presence.js');
const variablesCss = read('../../src/css/base/variables.css');

/** Declaration body of the first `selector { ... }` rule (brace-balanced, comments stripped). */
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
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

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
        -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 - 0.3413193965 * s ** 3,
        -0.0041960863 * l ** 3 - 0.7034186145 * m ** 3 + 1.7076147010 * s ** 3,
    ];
}
function srgbToLinear(srgb) {
    return srgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}
function hexToLinearRgb(hex) {
    const value = hex.replace('#', '');
    assert.match(value, /^[0-9a-f]{6}$/i, `unsupported hex color: ${hex}`);
    return srgbToLinear([0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255));
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
// Surfaces the badge can mount on: suite page, panel and pane tokens.
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary'];
const SELECTOR = '.plexiboard-connection[data-connection="reconnecting"]';

test('the reconnecting badge is emitted by the app JS (non-vacuity)', () => {
    assert.match(presenceJs, /reconnecting:\s*'Reconnecting…'/, 'the reconnecting label must exist');
    assert.match(presenceJs, /badge\.dataset\.connection\s*=\s*normalized/,
        'the JS must stamp the data-connection state the rule keys on');
});

test('the badge sets no background of its own (plain mount surfaces)', () => {
    const base = blockFor(artifactsCss, '.plexiboard-connection');
    assert.doesNotMatch(base, /background\s*:/,
        'base badge rule must stay background-free so the surface tokens below are the real backdrop');
});

test('reconnecting ink comes from the --warning token, bare literal gone', () => {
    const rule = blockFor(artifactsCss, SELECTOR);
    const color = rule.match(/^\s*color:\s*([^;]+);/m);
    assert.ok(color, 'reconnecting rule must set an explicit text colour');
    assert.equal(color[1].trim(), 'var(--warning)', 'no bare amber literal for warning ink');
    assert.doesNotMatch(rule, /#ffd166/i, 'the old hardcoded #ffd166 ink is gone');
    assert.match(variablesCss, /--warning:\s*oklch\(/,
        'the --warning token must be declared in the design system');
});

test('the old #ffd166 ink failed AA in the light theme (non-vacuity for the fix)', () => {
    const oldInk = hexToLinearRgb('#ffd166');
    for (const surface of SURFACES) {
        const ratio = contrastLin(oldInk, tokenLin('light', surface));
        assert.ok(ratio < 4.5, `old ink should fail AA in light theme on ${surface}, got ${ratio.toFixed(2)}:1`);
    }
});

test('--warning on the plain mount surfaces clears AA in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--warning');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, tokenLin(theme, surface));
            assert.ok(
                ratio >= 4.5,
                `${theme ?? 'root'}: --warning on ${surface} = ${ratio.toFixed(2)}:1, expected >= 4.5:1`,
            );
        }
    }
});
