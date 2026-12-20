/**
 * Reply-parent link contrast regression on the dark message surface.
 *
 * `.message-reply-ref` is the inline parent-message link rendered by
 * message-renderer.js for every reply (see thread-reply-parent-link-padding).
 * It painted `--text-muted` ink with `opacity: 0.8` on top of the chat surface
 * (`.main-content` uses `--bg-secondary`). Computed from the live tokens in
 * variables.css (OKLCH -> sRGB -> alpha composite -> WCAG luminance):
 *
 *   ocean (default theme): --text-muted @ 0.8 on --bg-secondary = 4.03:1
 *   midnight / abyss:      3.66:1
 *   forest / sunset:       ~4.00:1
 *
 * All below AA's 4.5:1 for normal-size text. The ink itself is fine (5.25-6.83:1),
 * so the fix removes the opacity dimming instead of changing the palette.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const messagesCss = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const layoutCss = readFileSync(new URL('../../src/css/layout/main-content.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, line-anchored). */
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

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** The CSS text for one theme block (or the root palette when t is null). */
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

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
function oklchToLinearRgb({ L, C, h }) {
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
    ];
}
function linearToSrgb(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}
function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(lin) {
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function contrast(a, b) {
    return contrastLin(oklchToLinearRgb(a), oklchToLinearRgb(b));
}
/** Alpha-composite the ink over the surface in sRGB, then measure contrast. */
function dimmedContrast(ink, surface, alpha) {
    const fg = oklchToLinearRgb(ink).map(linearToSrgb);
    const bg = oklchToLinearRgb(surface).map(linearToSrgb);
    const mixed = fg.map((v, i) => srgbToLinear(v * alpha + bg[i] * (1 - alpha)));
    return contrastLin(mixed, bg.map(srgbToLinear));
}

const DARK_THEMES = [null, 'dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

test('reply-parent link keeps muted ink and no longer dims itself with opacity', () => {
    const ref = blockFor(messagesCss, '.message-reply-ref');
    assert.match(ref, /color:\s*var\(--text-muted\)\s*;/, 'de-emphasis must come from the muted token');
    assert.doesNotMatch(ref, /\bopacity\s*:/, 'no opacity dimming: it pushed the link below AA');
    assert.match(ref, /border-(?:left|inline-start):\s*2px solid var\(--accent\)\s*;/, 'accent bar cue is unchanged');
    const hover = blockFor(messagesCss, '.message-reply-ref:hover');
    assert.match(hover, /color:\s*var\(--text-primary\)\s*;/, 'hover still brightens the link');
});

test('the message surface behind reply links is --bg-secondary', () => {
    const main = blockFor(layoutCss, '.main-content');
    assert.match(main, /background:\s*var\(--bg-secondary\)\s*;/
        || /background:\s*var\(--bg-secondary,\s*[^)]*\)\s*;/,
        'assert the surface the contrast numbers are measured against');
});

test('the old 0.8-dimmed muted ink failed AA on the dark message surface', () => {
    for (const theme of ['ocean', 'midnight', 'forest', 'sunset', 'abyss']) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--text-muted'));
        const before = dimmedContrast(ink, surface, 0.8);
        assert.ok(before < 4.5, `${theme}: dimmed parent link was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
    const oceanBefore = dimmedContrast(
        parseOklch(resolveToken('ocean', '--text-muted')),
        parseOklch(resolveToken('ocean', '--bg-secondary')),
        0.8,
    );
    assert.ok(oceanBefore < 4.1, `default ocean surface was ${oceanBefore.toFixed(2)}:1`);
});

test('undimmed --text-muted clears AA on the message surface in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--text-muted'));
        const after = contrast(ink, surface);
        assert.ok(after >= 4.5, `${theme ?? 'root'}: parent link was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
