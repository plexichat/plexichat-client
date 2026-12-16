/**
 * PlexiBoard offline sync fill danger contrast regression.
 *
 * `.plexiboard-sync-status[data-connection="offline"] .plexiboard-sync-fill`
 * painted the progress fill with the bare pale-pink literal `#ff9b9b` --
 * the last remaining declaration of that literal after the
 * `.capability-error` ink fix (capability-error-danger-ink-css). The fill
 * rests on the `.plexiboard-sync-progress` track (`--bg-tertiary`), and on
 * that pair the old fill measured ~1.64:1 in the light theme, below the
 * 3:1 WCAG non-text minimum for graphical objects, so the offline queued
 * progress nearly vanished against its track.
 *
 * The fix paints the offline fill with `--danger-hover`, the stronger
 * danger tone every theme declares (the same token `.capability-error`
 * and `.Join-status.broken` now use); it clears AA against the track in
 * every theme (>= ~6.8:1). Ratios are computed from the live tokens in
 * variables.css (OKLCH -> linear sRGB -> WCAG luminance), not hard-coded,
 * so future token drift fails here. Scalar CSS/JS-token + numeric
 * assertions only -- no DOM, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const artifactsCss = read('../../src/css/features/artifacts.css');
const historyJs = read('../../src/js/suite/apps/plexiboard/history.js');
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
const OFFLINE_FILL = '.plexiboard-sync-status[data-connection="offline"] .plexiboard-sync-fill';
// The fill rests on the .plexiboard-sync-progress track, which paints --bg-tertiary.
const TRACK = '--bg-tertiary';

test('the offline state is emitted by the app JS (non-vacuity)', () => {
    assert.match(
        historyJs,
        /connectionProgress\(connection = 'offline'/,
        'offline must be a reachable sync state',
    );
    assert.match(
        historyJs,
        /root\.dataset\.connection = model\.state|dataset\.connection = model\.state/,
        'renderConnectionProgress must stamp data-connection from the model state',
    );
    assert.match(
        historyJs,
        /plexiboard-sync-fill/,
        'the fill element must be emitted by the app JS',
    );
});

test('the fill rests on the --bg-tertiary progress track (non-vacuity for the contrast pair)', () => {
    const track = blockFor(artifactsCss, '.plexiboard-sync-progress');
    assert.match(track, /background:\s*var\(--bg-tertiary\)\s*;/, 'the track must paint --bg-tertiary');
});

test('the offline fill comes from the --danger-hover token', () => {
    const rule = blockFor(artifactsCss, OFFLINE_FILL);
    const bg = rule.match(/^\s*background:\s*([^;]+);/m);
    assert.ok(bg, 'offline fill rule must set an explicit background');
    assert.equal(bg[1].trim(), 'var(--danger-hover)', 'no bare pink literal for the offline fill');
    assert.doesNotMatch(rule, /#ff9b9b/i, 'the old hardcoded #ff9b9b fill is gone');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old #ff9b9b fill failed the 3:1 non-text minimum in the light theme (non-vacuity)', () => {
    const oldFill = hexToLinearRgb('#ff9b9b');
    const ratio = contrastLin(oldFill, tokenLin('light', TRACK));
    assert.ok(ratio < 3, `old fill should fail 3:1 in light theme, got ${ratio.toFixed(2)}:1`);
});

test('--danger-hover against the --bg-tertiary track clears AA in every theme', () => {
    for (const theme of THEMES) {
        const fill = tokenLin(theme, '--danger-hover');
        const ratio = contrastLin(fill, tokenLin(theme, TRACK));
        assert.ok(
            ratio >= 4.5,
            `${theme ?? 'root'}: --danger-hover on ${TRACK} = ${ratio.toFixed(2)}:1, expected >= 4.5:1`,
        );
    }
});
