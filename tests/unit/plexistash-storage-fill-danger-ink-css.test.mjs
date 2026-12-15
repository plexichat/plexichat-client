/**
 * PlexiStash high-storage fill danger contrast regression.
 *
 * `.plexistash-storage-fill.is-high` (painted by stash-home.js once
 * `percent_used >= 85`) filled the storage progressbar with
 * `var(--destructive, #ef4444)`. No theme declares `--destructive`, so
 * the hardcoded #ef4444 fallback always applied: on the
 * `.plexistash-storage-track` (`--bg-secondary`) it measured ~3.62:1
 * (nord) to ~3.76:1 (light), below the AA bar the sibling danger
 * fills clear, and it tracked no theme. This is the same undefined
 * danger token the sibling `.plexistash-danger` ink fix migrated off
 * (plexistash-danger-icon-ink-css); the fill was the remaining use.
 *
 * The fix paints the fill with `--danger-hover`, the stronger danger
 * tone every theme declares (the token `.plexistash-danger`, the
 * offline PlexiBoard sync fill and `.capability-error` already use);
 * it clears AA against the track in every theme (>= ~7.26:1). Ratios
 * are computed from the live tokens in variables.css (OKLCH ->
 * linear sRGB -> WCAG luminance), not hard-coded, so future token
 * drift fails here. Scalar assertions only -- no DOM.
 *
 * Re-audit note (ui-sync-fill-ink-recheck): at HEAD the literal
 * `#ff9b9b` survives only in comments/tests -- the offline sync fill
 * and `.capability-error` already paint `--danger-hover` -- so this
 * test also pins that no declaration reintroduces it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const plexistashCss = read('../../src/css/suite/plexistash.css');
const artifactsCss = read('../../src/css/features/artifacts.css');
const variablesCss = read('../../src/css/base/variables.css');
const stashHomeJs = read('../../src/js/suite/apps/plexistash/stash-home.js');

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

function hexToLinearRgb(hex) {
    const value = hex.replace('#', '');
    assert.match(value, /^[0-9a-f]{6}$/i, `unsupported hex color: ${hex}`);
    return [0, 2, 4].map((i) => {
        const srgb = parseInt(value.slice(i, i + 2), 16) / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
}

function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}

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
    throw new Error(`unbalanced block for: ${selector}`);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const TRACK = '--bg-secondary';

test('the high-storage fill is emitted by stash-home.js (non-vacuity)', () => {
    assert.match(stashHomeJs, /fill\.className = 'plexistash-storage-fill'/,
        'the fill element must be emitted by the app JS');
    assert.match(stashHomeJs, /classList\.toggle\('is-high', Number\(status\.percent_used\) >= 85\)/,
        'is-high must toggle on at >=85% used, a reachable state');
});

test('the fill rests on the --bg-secondary storage track (non-vacuity for the contrast pair)', () => {
    const track = blockFor(plexistashCss, '.plexistash-storage-track');
    assert.match(track, /background:\s*var\(--bg-secondary\)\s*;/, 'the track must paint --bg-secondary');
});

test('the high fill comes from --danger-hover, not the undefined --destructive fallback', () => {
    const block = blockFor(plexistashCss, '.plexistash-storage-fill.is-high');
    assert.match(block, /background:\s*var\(--danger-hover\)\s*;/,
        'high fill is the stronger danger-hover tone every theme declares');
    assert.doesNotMatch(block, /--destructive|#ef4444/,
        'no fill may reference the undeclared --destructive token or its hardcoded fallback');
    assert.doesNotMatch(variablesCss, /--destructive\s*:/,
        '--destructive is declared in no theme, so the old fallback always applied');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('no status/error fill declaration reintroduces the #ff9b9b literal (re-audit pin)', () => {
    for (const [name, css] of [['plexistash.css', plexistashCss], ['artifacts.css', artifactsCss]]) {
        const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
        assert.doesNotMatch(plain, /#ff9b9b/i, `${name} must carry no #ff9b9b declaration`);
    }
    const offline = blockFor(artifactsCss, '.plexiboard-sync-status[data-connection="offline"] .plexiboard-sync-fill');
    assert.match(offline, /background:\s*var\(--danger-hover\)\s*;/,
        'the offline sync fill stays on --danger-hover');
});

test('the old #ef4444 fallback fell below AA on the track (non-vacuity)', () => {
    for (const theme of ['light', 'nord']) {
        const ratio = contrastLin(hexToLinearRgb('#ef4444'), tokenLin(theme, TRACK));
        assert.ok(ratio < 4.5,
            `expected old #ef4444 fill to fail AA on ${theme} track, got ${ratio.toFixed(2)}:1`);
    }
});

test('--danger-hover against the --bg-secondary track clears AA in every theme', () => {
    for (const theme of THEMES) {
        const fill = tokenLin(theme, '--danger-hover');
        const ratio = contrastLin(fill, tokenLin(theme, TRACK));
        assert.ok(
            ratio >= 4.5,
            `${theme ?? 'root'}: --danger-hover on ${TRACK} = ${ratio.toFixed(2)}:1, expected >= 4.5:1`,
        );
    }
});
