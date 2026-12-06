/**
 * Contrast guard for the audio-attachment file-type glyph.
 *
 * `.attachment-audio .audio-icon` is the 48x48 tile that carries the 32px
 * music-note SVG on the `--bg-secondary` plate. It used the raw fill accent
 * `var(--accent)`. In the light theme `--accent` (oklch 78% 0.17 165deg) sits
 * at ~1.9:1 on the near-white `--bg-secondary` (100%) -- far below the WCAG
 * 1.4.11 3:1 floor for non-text graphics -- so the icon that identifies the
 * attachment as audio was effectively invisible. Use the ink token the rest of
 * this stylesheet already uses for accent glyphs: `--accent-ink` is deepened
 * in the light theme with color-mix toward black, and in every dark theme it
 * aliases `--accent` exactly (variables.css), so the dark appearance is
 * unchanged.
 *
 * Scalar CSS-token + numeric OKLCH contrast assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const variables = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const renderer = readFileSync(
    new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped, brace-matched). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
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

function parseOklch(value, label) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value for ${label}: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

function tokenIn(section, name) {
    const m = section.match(new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*([^;]+);`));
    assert.ok(m, `missing token ${name}`);
    return m[1].trim();
}

function themeSection(theme) {
    if (theme === null) return variables.slice(0, variables.indexOf('\n[data-theme='));
    const start = variables.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variables.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

/** Relative luminance of an OKLCH colour (Ottosson's OKLab -> linear sRGB). */
function luminance({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
    return 0.2126 * r + 0.7152 * g + 0.0722 * bb;
}

function contrast(fg, bg) {
    const lf = luminance(fg);
    const lb = luminance(bg);
    return (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
}

const root = themeSection(null);
const light = themeSection('light');
const accent = parseOklch(tokenIn(root, '--accent'), '--accent');
const lightPlate = parseOklch(tokenIn(light, '--bg-secondary'), 'light --bg-secondary');
const darkPlate = parseOklch(tokenIn(root, '--bg-secondary'), 'root --bg-secondary');
// Light-theme ink token: color-mix(in oklch, var(--accent), black 45%).
// Mixing toward oklch(0% 0 0deg) scales L and C by the accent share.
const ink = { L: accent.L * 0.55, C: accent.C * 0.55, h: accent.h };

test('audio attachments really render the icon tile (non-vacuity)', () => {
    assert.match(renderer, /class="audio-icon"/, 'renderer emits the audio icon tile');
    assert.match(renderer, /class="audio-preview-container"/, 'renderer emits its row container');
});

test('audio icon uses ink accent, not the raw fill accent, on its plate', () => {
    const base = blockFor('.attachment-audio .audio-icon');
    assert.match(base, /color:\s*var\(--accent-ink\)\s*;/, 'glyph ink must be the contrast-safe accent ink');
    assert.doesNotMatch(base, /color:\s*var\(--accent\)\s*;/, 'raw --accent (fill) is unreadable on the light plate');
    assert.match(base, /background:\s*var\(--bg-secondary\)\s*;/, 'the icon still sits on its themed plate');
});

test('ink token is the deepened light-theme value and the exact dark alias', () => {
    assert.match(light, /--accent-ink:\s*color-mix\(in oklch, var\(--accent\), black 45%\)\s*;/,
        'light --accent-ink deepens the accent toward black by 45%');
    assert.match(root, /--accent-ink:\s*var\(--accent\)\s*;/, 'dark/default ink aliases the accent exactly');
});

test('raw accent fails the 3:1 non-text floor on the light plate; ink clears it', () => {
    const before = contrast(accent, lightPlate);
    assert.ok(before < 3, `raw --accent on the light plate was ${before.toFixed(2)}:1 (expected < 3:1)`);
    const after = contrast(ink, lightPlate);
    assert.ok(after >= 3, `--accent-ink on the light plate is ${after.toFixed(2)}:1 (expected >= 3:1)`);
});

test('dark appearance is unchanged: the aliased accent already clears 3:1 there', () => {
    const ratio = contrast(accent, darkPlate);
    assert.ok(ratio >= 3, `raw accent on the dark/default plate is ${ratio.toFixed(2)}:1 (expected >= 3:1)`);
});
