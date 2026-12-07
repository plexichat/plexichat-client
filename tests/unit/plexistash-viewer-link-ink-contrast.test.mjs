/**
 * PlexiStash link-preview ink contrast regression (light theme).
 *
 * `linkNode()` in `src/js/suite/apps/plexistash/viewer.js` renders a
 * `.plexistash-viewer-link` panel for a Stash item of type "link": a Phosphor
 * link glyph plus an `<a>` whose text is the stored URL (or a visible
 * "No safe link is stored for this item." fallback). The rule paints both the
 * container and the anchor with `color: var(--accent)` -- the raw accent
 * *fill* token -- on `background: var(--bg-primary)`, an opaque surface that
 * is near-white in the light theme (`oklch(97% 0 0deg)`), while `--accent`
 * stays the bright mint fill `oklch(78% 0.17 165deg)`. Computed from the live
 * tokens (OKLCH -> linear sRGB -> WCAG luminance) that pair lands well below
 * WCAG AA's 4.5:1 small-text floor, so the URL is unreadable in the light
 * theme even though the same rule is fine on the dark themes.
 *
 * `--accent-ink` is the token's declared "accent used as *ink*" counterpart:
 * dark themes alias it to `--accent` unchanged, the light theme deepens it
 * with color-mix so small text clears AA. The fix switches only these two
 * ink declarations; the border, geometry, href handling and render path are
 * untouched. Ratios are computed from the live token declarations rather
 * than hard-coded, so token drift that breaks AA fails this test.
 *
 * Distinct surface from the already-fixed PlexiStash/PlexiSuite ink surfaces:
 * pinned label, file-icon tile, view-toggle, breadcrumb-root, active tab /
 * collection / version-current / view-item, wizard step chip, workspace app
 * chip, suite rail and @mention. None of those selectors cover the link
 * preview panel rendered by this viewer.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/suite/plexistash.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const viewerJs = readFileSync(new URL('../../src/js/suite/apps/plexistash/viewer.js', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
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

/** CSS text for one theme block (or the root palette when theme is null). */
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

/** The accent-text token: plain OKLCH alias, or the light-theme color-mix. */
function accentInk(theme) {
    const raw = resolveToken(theme, '--accent-ink');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected accent-ink mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const accent = parseOklch(resolveToken(theme, '--accent'));
    return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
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
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Contrast of an OKLCH ink over an opaque themed surface token. */
function opaqueContrast(theme, ink, surface) {
    return contrastLin(
        oklchToLinearRgb(ink),
        oklchToLinearRgb(parseOklch(resolveToken(theme, surface))),
    );
}

const LINK = '.plexistash-viewer-link';
const ANCHOR = '.plexistash-viewer-link a';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const linkBlock = blockFor(css, LINK);
const anchorBlock = blockFor(css, ANCHOR);

test('link preview is small text on an opaque surface', () => {
    assert.match(linkBlock, /background:\s*var\(--bg-primary\)\s*;/,
        'the opaque surface token is unchanged');
    assert.match(anchorBlock, /overflow:\s*hidden\s*;/, 'the anchor is the visible URL label');
    assert.ok(/oklch\(97%/.test(resolveToken('light', '--bg-primary')),
        'light --bg-primary is the near-white opaque surface');
});

test('raw --accent fill ink failed AA on the light opaque surfaces', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = opaqueContrast('light', rawInk, surface);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('link preview ink uses the theme-aware accent-ink token', () => {
    for (const [selector, block] of [[LINK, linkBlock], [ANCHOR, anchorBlock]]) {
        assert.match(block, /color:\s*var\(--accent-ink\)\s*;/,
            `${selector} must use the accent-text token`);
        assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
            'raw --accent is a fill colour that fails AA on the opaque light surface');
    }
});

test('accent-ink clears AA on every themed opaque surface without regressions', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = opaqueContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: link ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES) {
        const after = opaqueContrast(theme, accentInk(theme), '--bg-primary');
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: link ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});

test('viewer.js renders the link preview panel and its visible label', () => {
    assert.match(viewerJs, /className\s*=\s*['"]plexistash-viewer-link['"]/,
        'viewer.js renders the panel that exposes this rule');
    assert.match(viewerJs, /anchor\.textContent\s*=\s*href/,
        'the anchor carries the visible URL text');
    assert.match(viewerJs, /No safe link is stored for this item\./,
        'the fallback span also carries visible text');
});
