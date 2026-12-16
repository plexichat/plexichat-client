/**
 * Data-export failed/denied status badge danger contrast regression.
 *
 * Re-audit of the remaining storage/status fills after the PlexiStash
 * high-storage fill moved to --danger-hover (plexistash-storage-fill-
 * danger-ink-css) and the offline PlexiBoard sync fill already painted
 * --danger-hover: those two are pinned below. The last status fill still
 * on an undefined danger token was the data-export badge pair:
 * `.data-export-status.failed`/`.denied` washed with
 * `var(--error-soft, rgb(220, 53, 69, ...))`. No theme declares
 * `--error-soft`, so the hardcoded red fallback always applied, and the
 * `--error` ink on that wash fell to ~4.38:1 (sunset, on the
 * `--bg-elevated` export-item surface) -- below AA for the 12px bold
 * badge label.
 *
 * The fix tints the wash from `--danger-hover` via color-mix and inks
 * with `--danger-hover` (the stronger danger tone every theme declares,
 * as the storage/sync fills use); it clears AA on every theme surface
 * at both alphas. Ratios are computed from the live tokens in
 * variables.css (OKLCH -> linear sRGB -> alpha composite -> WCAG
 * luminance), not hard-coded. Scalar assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const settingsCss = read('../../src/css/features/settings.css');
const plexistashCss = read('../../src/css/suite/plexistash.css');
const artifactsCss = read('../../src/css/features/artifacts.css');
const inputsCss = read('../../src/css/components/inputs.css');
const variablesCss = read('../../src/css/base/variables.css');
const dataExportJs = read('../../src/js/settings/account/data-export.js');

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
        -0.0041960863 * l ** 3 - 0.7034186147 * m ** 3 + 1.7076147010 * s ** 3,
    ];
}
function linearToSrgb(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}
function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenSrgb(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name))).map(linearToSrgb);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}

/** Ink vs an alpha wash of `washSrgb` composited over a themed surface. */
function washContrast(theme, inkName, washSrgb, alpha, surface) {
    const bg = tokenSrgb(theme, surface);
    const washed = washSrgb.map((v, i) => v * alpha + bg[i] * (1 - alpha)).map(srgbToLinear);
    return contrastLin(tokenLin(theme, inkName), washed);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const HARD_WASH = [220 / 255, 53 / 255, 69 / 255]; // rgb(220, 53, 69), the old fallback
const BADGES = [
    ['.data-export-status.failed', 0.18],
    ['.data-export-status.denied', 0.12],
];

test('failed/denied badges are emitted, small bold text on the --bg-elevated item surface (non-vacuity)', () => {
    assert.match(dataExportJs, /status\.className = `data-export-status \$\{statusKey\}`/,
        'the badge element must be emitted by the app JS');
    assert.match(dataExportJs, /failed: 'Failed'/, 'failed is a reachable status');
    assert.match(dataExportJs, /denied: 'Denied'/, 'denied is a reachable status');
    const base = blockFor(settingsCss, '.data-export-status');
    assert.match(base, /font-size:\s*var\(--text-xs\)\s*;/, 'the 4.5:1 AA floor applies');
    assert.match(base, /font-weight:\s*600\s*;/, 'the label is bold');
    const item = blockFor(settingsCss, '.data-export-item');
    assert.match(item, /background:\s*var\(--bg-elevated\b/,
        'the badge rests on the --bg-elevated export-item surface');
});

test('failed/denied wash and ink come from --danger-hover, not the undefined --error-soft fallback', () => {
    for (const [selector, alpha] of BADGES) {
        const block = blockFor(settingsCss, selector);
        assert.match(block,
            new RegExp(`background:\\s*color-mix\\(in srgb, var\\(--danger-hover\\) ${alpha * 100}%, transparent\\)\\s*;`),
            `${selector} wash must be tinted from --danger-hover`);
        assert.match(block, /color:\s*var\(--danger-hover\)\s*;/,
            `${selector} ink must be --danger-hover`);
        assert.doesNotMatch(block, /--error-soft|220,\s*53,\s*69|var\(--error\)/,
            `${selector} must not reference the undeclared --error-soft, its hardcoded fallback, or --error ink`);
    }
    assert.doesNotMatch(variablesCss, /--error-soft\s*:/,
        '--error-soft is declared in no theme, so the old fallback always applied');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old pair fell below AA on the sunset --bg-elevated surface (non-vacuity)', () => {
    const before = washContrast('sunset', '--error', HARD_WASH, 0.18, '--bg-elevated');
    assert.ok(before < 4.5,
        `expected old --error on hardcoded wash to fail AA (sunset/--bg-elevated), got ${before.toFixed(2)}:1`);
});

test('--danger-hover ink on its own wash clears AA in every theme on every surface', () => {
    for (const [, alpha] of BADGES) {
        for (const theme of THEMES) {
            const wash = tokenSrgb(theme, '--danger-hover');
            for (const surface of SURFACES) {
                const ratio = washContrast(theme, '--danger-hover', wash, alpha, surface);
                assert.ok(ratio >= 4.5,
                    `${theme ?? 'root'} ${surface} alpha ${alpha}: --danger-hover badge = ${ratio.toFixed(2)}:1, expected >= 4.5:1`);
            }
        }
    }
});

test('re-audit: the other storage/status fills stay on declared danger tokens', () => {
    const high = blockFor(plexistashCss, '.plexistash-storage-fill.is-high');
    assert.match(high, /background:\s*var\(--danger-hover\)\s*;/,
        'high-storage fill stays on --danger-hover');
    assert.doesNotMatch(high, /--destructive|#ef4444/,
        'high-storage fill must not return to the undefined --destructive fallback');
    const offline = blockFor(artifactsCss, '.plexiboard-sync-status[data-connection="offline"] .plexiboard-sync-fill');
    assert.match(offline, /background:\s*var\(--danger-hover\)\s*;/,
        'offline sync fill stays on --danger-hover');
    const dot = blockFor(inputsCss, '.server-status-dot.err');
    assert.match(dot, /background:\s*var\(--error\b/,
        'status dot paints the declared --error token');
    assert.match(variablesCss, /--error:\s*oklch\(/,
        '--error is declared, so the dot fallback never applies');
    assert.doesNotMatch(variablesCss, /--destructive\s*:/,
        '--destructive remains declared in no theme');
});
