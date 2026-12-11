/**
 * PlexiStash danger icon-button ink contrast regression.
 *
 * `.plexistash-danger` (the bulk-actions Delete trash command button in
 * stash-home.js and the danger card-menu item in launcher/home-view.js)
 * inked its icon/label with `var(--destructive, #ef4444)`. No theme
 * declares `--destructive`, so it always fell back to the hardcoded
 * #ef4444, which drops below WCAG AA on the flat surfaces these small
 * buttons rest on in most themes (worst: nord --bg-hover).
 *
 * The fix inks with `--danger-hover`, the stronger danger tone every
 * theme declares and the one `.icon-btn.danger` uses for the identical
 * small-icon-button role; it clears AA on every flat surface in every
 * theme. Ratios are computed from the live tokens in variables.css
 * (OKLCH -> linear sRGB -> WCAG luminance), not hard-coded, so future
 * token drift fails here. Scalar assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const plexistashCss = read('../../src/css/suite/plexistash.css');
const variablesCss = read('../../src/css/base/variables.css');
const stashHomeJs = read('../../src/js/suite/apps/plexistash/stash-home.js');
const homeViewJs = read('../../src/js/suite/launcher/home-view.js');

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
        -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 + 0.3413193965 * s ** 3,
        -0.0041960863 * l ** 3 + 2.6097574011 * m ** 3 - 0.6869886225 * s ** 3,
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
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];

test('plexistash-danger is live on the Delete trash command and card menu item', () => {
    assert.match(stashHomeJs, /commandButton\('Delete', 'trash', [\s\S]*?'plexistash-danger'\)/,
        'stash-home.js renders the bulk Delete trash button with plexistash-danger');
    assert.match(homeViewJs, /danger \? ' plexistash-danger' : ''/,
        'home-view.js renders danger card-menu items with plexistash-danger');
});

test('plexistash-danger ink uses --danger-hover, not the undefined --destructive fallback', () => {
    const block = blockFor(plexistashCss, '.plexistash-danger');
    assert.match(block, /color:\s*var\(--danger-hover\)\s*;/,
        'danger ink is the stronger danger-hover tone every theme declares');
    assert.doesNotMatch(block, /--destructive|#ef4444/,
        'no rule may reference the undeclared --destructive token or its hardcoded fallback');
    assert.doesNotMatch(variablesCss, /--destructive\s*:/,
        '--destructive is declared in no theme, so the old fallback always applied');
});

test('the old #ef4444 fallback fell below AA on flat surfaces (non-vacuity)', () => {
    const ratio = contrastLin(hexToLinearRgb('#ef4444'), tokenLin('nord', '--bg-hover'));
    assert.ok(ratio < 4.5,
        `expected old #ef4444 ink to fail AA on nord --bg-hover, got ${ratio.toFixed(2)}:1`);
});

test('--danger-hover ink clears AA on every flat surface in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, tokenLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --danger-hover on ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});
