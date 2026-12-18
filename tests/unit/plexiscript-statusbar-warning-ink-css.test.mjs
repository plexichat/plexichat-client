/**
 * PlexiScript status-bar warning ink contrast regression.
 *
 * Re-audit of the readonly/connection/status banners after the
 * `.plexiboard-reconnecting` #ffd166 -> var(--warning) fix found the
 * sibling status pattern still live here: `.plexiscript-statusbar`
 * pinned its fill to the dark literal `#0f172a` while its inks are
 * theme tokens. In the light theme those tokens are deepened for
 * pale surfaces, so on the fixed dark fill the warning breakpoint
 * chip (`--warning` on its 15% amber wash) measured ~1.8:1 and the
 * muted status text ~2.4:1 -- the same blank-status failure as the
 * #ffd166 badges. The bar now sits on the themed `--bg-secondary`
 * surface (the sibling PlexiScribe status bar's surface), the
 * presence badge's bare `#a5b4fc` ink is bound to `--accent-ink`,
 * and the remote-active chip carries an explicit `--text-secondary`
 * ink instead of inheriting a `--text-muted` that fell to ~4.2:1 on
 * its wash in abyss/midnight. Every ink on the new surface clears
 * AA in every theme. Ratios are computed from the live tokens in
 * variables.css (OKLCH -> linear sRGB, washes alpha-composited in
 * sRGB -> WCAG luminance), not hard-coded, so token drift fails
 * here. Scalar CSS/JS-token + numeric assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscript.css');
const plexiscriptJs = read('../../src/js/plexiscript.js');
const debugPanelJs = read('../../src/js/plexiscript/debug-panel.js');
const variablesCss = read('../../src/css/base/variables.css');

/** Declaration body of the first `selector { ... }` rule (brace-balanced, comments stripped). */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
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

function rawToken(theme, name) {
    for (const section of [themeSection(theme), themeSection(null)].filter(Boolean)) {
        const m = section.match(new RegExp(`${name.replace(/[-]/g, '\\-')}:\\s*([^;]+);`));
        if (m) return m[1].trim();
    }
    return null;
}

/** Resolve a token to an OKLCH triple, following var() aliases and the
 *  light theme's `--accent-ink: color-mix(in oklch, var(--accent), black 45%)`
 *  (component-wise interpolation toward black's oklch(0 0 0)). */
function tokenOklch(theme, name) {
    let value = rawToken(theme, name);
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    for (let hops = 0; hops < 4 && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)\)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = rawToken(theme, inner[1]);
        assert.ok(value, `missing alias target: ${inner[1]}`);
    }
    const mix = value.match(/^color-mix\(in oklch,\s*var\(([^)]+)\),\s*black\s+([\d.]+)%\)$/);
    if (mix) {
        const base = tokenOklch(theme, mix[1]);
        const keep = 1 - Number(mix[2]) / 100;
        return { L: base.L * keep, C: base.C * keep, h: base.h };
    }
    return parseOklch(value);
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
function linearToSrgb(lin) {
    return lin.map((x) => {
        const c = Math.max(0, Math.min(1, x));
        return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    });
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
/** Alpha-composite a wash colour over a surface, in sRGB (as browsers paint). */
function washOver(washLin, alpha, surfaceLin) {
    const w = linearToSrgb(washLin);
    const s = linearToSrgb(surfaceLin);
    return srgbToLinear(w.map((x, i) => alpha * x + (1 - alpha) * s[i]));
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(tokenOklch(theme, name));
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const BAR = '.plexiscript-statusbar';
const CHIP = '.plexiscript-statusbar .breakpoint-chip';
const PRESENCE = '.plexiscript-statusbar .presence-badge';
const REMOTE = '.plexiscript-statusbar .remote-active';
// The chip washes as committed (unchanged by the fix).
const AMBER_WASH = hexToLinearRgb('#fbbf24');
const INDIGO_WASH = hexToLinearRgb('#6366f1');
const GREEN_WASH = hexToLinearRgb('#29d99b');
const OLD_FILL = hexToLinearRgb('#0f172a');

function surface(theme) { return tokenLin(theme, '--bg-secondary'); }

test('the status bar chips are emitted by the app JS (non-vacuity)', () => {
    assert.match(debugPanelJs, /chip\.className\s*=\s*"breakpoint-chip"/,
        'the breakpoint chip must be mounted by debug-panel.js');
    assert.match(plexiscriptJs, /badge\.className\s*=\s*"presence-badge"/,
        'the presence badge must be mounted by plexiscript.js');
    assert.match(plexiscriptJs, /badge\.className\s*=\s*"remote-active"/,
        'the remote-active chip must be mounted by plexiscript.js');
});

test('the bar fill is the themed surface; chip inks are theme tokens', () => {
    const bar = blockFor(css, BAR);
    assert.match(bar, /background:\s*var\(--bg-secondary\)\s*;/,
        'the bar must paint on the themed --bg-secondary surface');
    assert.doesNotMatch(bar, /#0f172a/i, 'the pinned dark fill is gone from the bar rule');
    assert.match(bar, /color:\s*var\(--text-muted\)\s*;/, 'base status text stays on --text-muted');

    const chipColor = blockFor(css, CHIP).match(/^\s*color:\s*([^;]+);/m);
    assert.ok(chipColor, 'breakpoint chip must set an explicit ink');
    assert.equal(chipColor[1].trim(), 'var(--warning)', 'warning chip ink is the --warning token');

    const presenceColor = blockFor(css, PRESENCE).match(/^\s*color:\s*([^;]+);/m);
    assert.ok(presenceColor, 'presence badge must set an explicit ink');
    assert.equal(presenceColor[1].trim(), 'var(--accent-ink)', 'presence ink is the --accent-ink token');

    const remoteColor = blockFor(css, REMOTE).match(/^\s*color:\s*([^;]+);/m);
    assert.ok(remoteColor, 'remote-active chip must set an explicit ink');
    assert.equal(remoteColor[1].trim(), 'var(--text-secondary)', 'remote ink is the --text-secondary token');
});

test('the old pinned-dark pairing failed AA in the light theme (non-vacuity)', () => {
    const chip = contrastLin(tokenLin('light', '--warning'), washOver(AMBER_WASH, 0.15, OLD_FILL));
    assert.ok(chip < 4.5, `old warning chip should fail AA in light theme, got ${chip.toFixed(2)}:1`);
    const base = contrastLin(tokenLin('light', '--text-muted'), OLD_FILL);
    assert.ok(base < 4.5, `old muted text should fail AA in light theme, got ${base.toFixed(2)}:1`);
    const presence = contrastLin(hexToLinearRgb('#a5b4fc'), washOver(INDIGO_WASH, 0.15, surface('light')));
    assert.ok(presence < 4.5, `old presence ink should fail AA on the new surface, got ${presence.toFixed(2)}:1`);
});

test('every status-bar ink clears AA on --bg-secondary in every theme', () => {
    for (const theme of THEMES) {
        const label = theme ?? 'root';
        const checks = [
            ['--text-muted on --bg-secondary', tokenLin(theme, '--text-muted'), surface(theme)],
            ['--warning on amber wash', tokenLin(theme, '--warning'), washOver(AMBER_WASH, 0.15, surface(theme))],
            ['--accent-ink on indigo wash', tokenLin(theme, '--accent-ink'), washOver(INDIGO_WASH, 0.15, surface(theme))],
            ['--text-secondary on green wash', tokenLin(theme, '--text-secondary'), washOver(GREEN_WASH, 0.15, surface(theme))],
        ];
        for (const [name, ink, bg] of checks) {
            const ratio = contrastLin(ink, bg);
            assert.ok(ratio >= 4.5, `${label}: ${name} = ${ratio.toFixed(2)}:1, expected >= 4.5:1`);
        }
    }
});
