/**
 * PlexiStash failed-upload bar danger ink contrast regression.
 *
 * markFailed() in upload.js repainted the failed row's progress fill
 * with `var(--danger-color, #e5484d)`. No theme declares
 * `--danger-color`, so the hardcoded `#e5484d` fallback always applied;
 * against the upload queue panel (`--bg-elevated`, visible behind the
 * inline transparent track in nord) it falls below the 3:1 non-text
 * minimum (~2.56:1), and against the shared track's `--bg-tertiary`
 * too (~2.89:1). This is the same undefined token the PlexiStash
 * delete-dialog fix (plexistash-dialog-danger-ink-css) removed from
 * the dialog head icon, surviving in the upload fail path.
 *
 * The fix paints the failed bar with `--danger-hover`, the stronger
 * danger tone every theme declares and the one the dialog danger ink
 * and `.plexistash-danger` use; it clears AA on both adjacent
 * surfaces in every theme. Ratios are computed from the live tokens
 * in variables.css (OKLCH -> linear sRGB -> WCAG luminance), not
 * hard-coded, so future token drift fails here. Scalar assertions
 * only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const uploadJs = read('../../src/js/suite/apps/plexistash/upload.js');
const variablesCss = read('../../src/css/base/variables.css');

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

/** markFailed() body with line comments stripped (the fix's comment names the old fallback). */
function markFailedCode() {
    const start = uploadJs.indexOf("markFailed(message = 'Failed')");
    assert.notEqual(start, -1, 'upload.js must define markFailed');
    const end = uploadJs.indexOf('isCancelled', start);
    assert.notEqual(end, -1, 'markFailed block must terminate before isCancelled');
    return uploadJs.slice(start, end).replace(/\/\/[^\n]*/g, '');
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
// Adjacent surfaces: queue panel the transparent inline track reveals
// (--bg-elevated) and the shared track class fill (--bg-tertiary).
const SURFACES = ['--bg-elevated', '--bg-tertiary'];

test('the failed-upload bar repaint is live in markFailed', () => {
    const code = markFailedCode();
    assert.match(code, /row\.classList\.add\('is-error'\)/,
        'markFailed marks the row is-error');
    assert.match(code, /icon\.className = 'ph ph-warning-circle'/,
        'markFailed swaps in the warning-circle icon');
    assert.match(code, /bar\.style\.background = 'var\(--danger-hover\)'/,
        'markFailed repaints the failed bar with the stronger danger-hover tone');
});

test('failed bar ink uses --danger-hover, not the undefined --danger-color fallback', () => {
    const code = markFailedCode();
    assert.doesNotMatch(code, /--danger-color|#e5484d/i,
        'markFailed may not reference the undeclared --danger-color token or its hardcoded fallback');
    assert.doesNotMatch(variablesCss, /--danger-color\s*:/,
        '--danger-color is declared in no theme, so the old fallback always applied');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old #e5484d fallback fell below 3:1 on the queue panel surface (non-vacuity)', () => {
    const oldInk = hexToLinearRgb('#e5484d');
    for (const surface of SURFACES) {
        const ratio = contrastLin(oldInk, tokenLin('nord', surface));
        assert.ok(ratio < 3.0,
            `expected old #e5484d ink to fail the 3:1 non-text minimum on nord ${surface}, got ${ratio.toFixed(2)}:1`);
    }
});

test('--danger-hover ink clears AA on the panel and track surfaces in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        for (const surface of SURFACES) {
            const ratio = contrastLin(ink, tokenLin(theme, surface));
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} --danger-hover on ${surface}: ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
    }
});
