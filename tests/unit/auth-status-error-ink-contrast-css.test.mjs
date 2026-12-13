/**
 * Contrast guard for the login/register error banner ink.
 *
 * `.status-message.error` (utilities/helpers.css) paints the semantic
 * `--error` ink on a 15% `--error` tint over the auth card (`--bg-secondary`).
 * Tinting the surface toward the ink shortens the distance between them, and
 * on the lightest dark theme (nord, `--bg-secondary` at 30%) the pair fell to
 * ~4.4:1 - below WCAG AA's 4.5:1 for normal text, even though the raw error
 * token clears AA on the plain card. The ink is now pulled 30% toward
 * `--text-primary`, which moves it away from the tint in both directions
 * (darker on the light theme, lighter on the dark ones).
 *
 * Scalar CSS-token + numeric OKLCH contrast assertions only - no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/utilities/helpers.css', import.meta.url), 'utf8');
const variables = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-matched). */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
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

function tokenIn(section, name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = section.match(new RegExp(`${escaped}:\\s*([^;]+);`));
    assert.ok(m, `missing token ${name}`);
    return m[1].trim();
}

/** Root block plus every `[data-theme="…"]` block, discovered from the file. */
function themeSections() {
    const root = variables.slice(0, variables.indexOf('\n[data-theme='));
    const sections = [['root', root]];
    const re = /\[data-theme="([^"]+)"\]\s*\{/g;
    let match;
    while ((match = re.exec(variables))) {
        const start = match.index;
        const rest = variables.slice(start + match[0].length);
        const next = rest.search(/\n\[data-theme="/);
        const end = next === -1 ? variables.length : start + match[0].length + next;
        sections.push([match[1], variables.slice(start, end)]);
    }
    return sections;
}

/** A theme's value, falling back to the root block like the cascade does. */
function themeToken(theme, byTheme, root, name) {
    const section = byTheme.get(theme);
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (section && new RegExp(`${escaped}:`).test(section)) {
        return tokenIn(section, name);
    }
    return tokenIn(root, name);
}

function parseOklch(value, label) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*\)/);
    assert.ok(m, `unsupported OKLCH value for ${label}: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** OKLCH -> clamped sRGB channels (0-255), Ottosson's OKLab -> linear sRGB. */
function toSrgb({ L, C, h }) {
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
    ].map((linear) => {
        const v = Math.min(1, Math.max(0, linear));
        const gamma = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
        return gamma * 255;
    });
}

function luminance([r, g, b]) {
    const f = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Plain sRGB alpha/percentage compositing, the same maths the browser uses. */
function mix(a, b, shareB) {
    return a.map((v, i) => v * (1 - shareB) + b[i] * shareB);
}

const banner = blockFor(css, '.status-message.error');
const tintMatch = banner.match(/background:\s*color-mix\(in srgb, var\(--error\) ([\d.]+)%, transparent\)/);
const inkMatch = banner.match(/color:\s*color-mix\(in srgb, var\(--error\), var\(--text-primary\) ([\d.]+)%\)/);

test('the error banner still tints the surface with the semantic error token', () => {
    assert.ok(tintMatch, 'background must stay a color-mix of --error over transparency');
    const tint = Number(tintMatch[1]) / 100;
    assert.ok(tint > 0 && tint <= 0.2, `unexpected tint share: ${tint}`);
});

test('the banner ink keeps the error hue but gains foreground contrast', () => {
    assert.ok(inkMatch, 'color must mix --error with --text-primary');
    const share = Number(inkMatch[1]) / 100;
    assert.ok(share > 0 && share < 0.5,
        `ink must stay majority error, got ${share} toward --text-primary`);
});

test('raw error ink fails AA on its own tint in nord, every theme clears it after the fix', () => {
    const tint = Number(tintMatch[1]) / 100;
    const share = Number(inkMatch[1]) / 100;
    const root = variables.slice(0, variables.indexOf('\n[data-theme='));
    const sections = themeSections();
    const byTheme = new Map(sections);
    assert.ok(sections.length >= 8, 'expected the full theme set in variables.css');

    let rawNord = null;
    for (const [theme] of sections) {
        const error = toSrgb(parseOklch(themeToken(theme, byTheme, root, '--error'), `${theme} --error`));
        const card = toSrgb(parseOklch(themeToken(theme, byTheme, root, '--bg-secondary'), `${theme} --bg-secondary`));
        const text = toSrgb(parseOklch(themeToken(theme, byTheme, root, '--text-primary'), `${theme} --text-primary`));

        const tinted = mix(card, error, tint);
        const raw = contrast(error, tinted);
        const fixed = contrast(mix(error, text, share), tinted);

        if (theme === 'nord') rawNord = raw;
        assert.ok(fixed >= 4.5,
            `${theme}: error ink on its tint is ${fixed.toFixed(2)}:1 after the fix (expected >= 4.5:1)`);
        assert.ok(fixed > raw,
            `${theme}: the blend must increase contrast (${raw.toFixed(2)} -> ${fixed.toFixed(2)})`);
    }
    assert.ok(rawNord !== null, 'nord theme must be present');
    assert.ok(rawNord < 4.5,
        `nord: raw --error on its own tint was ${rawNord.toFixed(2)}:1 (expected < 4.5:1)`);
});
