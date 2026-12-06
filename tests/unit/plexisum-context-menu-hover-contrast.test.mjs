/**
 * PlexiSum grid context-menu hover/focus ink contrast regression (light theme).
 *
 * `.plexisum-context-menu button:hover` / `:focus-visible` tints each menu
 * item with the theme-aware `--bg-hover` wash. The base rule uses the
 * theme-aware `--text-primary` foreground, but the hover/focus rule overrode
 * it with `color: var(--accent)` — the raw accent *fill* colour. In the dark
 * themes that bright ink reads fine on the dark wash, but in the light theme
 * `--bg-hover` is near-white (oklch 86%) while `--accent` stays a bright teal,
 * landing at ~1.22:1 — far below WCAG AA's 4.5:1 for the small menu labels.
 *
 * The fix switches only that ink to `--accent-ink`: dark themes alias it to
 * `--accent` (unchanged), while the light theme deepens it via color-mix so it
 * clears AA on the wash (5.06:1) without touching the wash, border or base
 * ink. Ratios are computed from the token declarations in variables.css, not
 * hard-coded, so token drift that breaks AA fails this test.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sumCss = readFileSync(new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const editingJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url),
    'utf8',
);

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

/** Declaration block for the two-selector hover/focus rule. */
function hoverBlock(css) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf('.plexisum-context-menu button:hover,');
    assert.notEqual(start, -1, 'missing context-menu hover/focus rule');
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail('unbalanced CSS block for context-menu hover/focus rule');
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

/** Raw accent fill ink for a theme. */
function accent(theme) { return parseOklch(resolveToken(theme, '--accent')); }

/** The accent-text token: plain OKLCH alias, or the light-theme color-mix. */
function accentInk(theme) {
    const raw = resolveToken(theme, '--accent-ink');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected accent-ink mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const base = accent(theme);
    return { L: base.L * keep, C: base.C * keep, h: base.h };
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
function inkOverSurface(theme, ink, surface) {
    return contrastLin(oklchToLinearRgb(ink), oklchToLinearRgb(parseOklch(resolveToken(theme, surface))));
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

test('context-menu label is small text and the wash is untouched', () => {
    const base = blockFor(sumCss, '.plexisum-context-menu button');
    assert.match(base, /font-size:\s*var\(--text-sm\)\s*;/,
        'menu items use small text, so the 4.5:1 AA floor applies');
    assert.match(base, /color:\s*var\(--text-primary\)\s*;/,
        'the base rule already uses theme-aware foreground ink');
    const hover = hoverBlock(sumCss);
    assert.match(hover, /background:\s*var\(--bg-hover\)\s*;/,
        'the wash is untouched by the fix');
});

test('raw --accent fill ink failed AA on the light --bg-hover wash', () => {
    const before = inkOverSurface('light', accent('light'), '--bg-hover');
    assert.ok(before < 4.5,
        `light on --bg-hover: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
});

test('hover/focus ink uses the theme-aware accent-ink token', () => {
    const hover = hoverBlock(sumCss);
    assert.match(hover, /color:\s*var\(--accent-ink\)\s*;/,
        'the context-menu hover/focus state must use the accent-text token');
    assert.doesNotMatch(hover, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the light wash');
});

test('accent-ink clears AA on the light wash and never regresses a theme', () => {
    const lightAfter = inkOverSurface('light', accentInk('light'), '--bg-hover');
    assert.ok(lightAfter >= 4.5,
        `light on --bg-hover: hover ink was ${lightAfter.toFixed(2)}:1 (expected >= 4.5)`);
    for (const theme of THEMES) {
        const after = inkOverSurface(theme, accentInk(theme), '--bg-primary');
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: hover ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
        if (theme !== 'light') {
            assert.deepEqual(accentInk(theme), accent(theme),
                `${theme ?? 'root'} accent-ink aliases --accent, so non-light themes are unchanged`);
        }
    }
});

test('context-menu items are mounted live by the PlexiSum editing layer', () => {
    assert.match(editingJs, /menu\.className = 'plexisum-context-menu'/,
        'the themed hover rule must back a live surface, not dead CSS');
    assert.match(editingJs, /button\.textContent = item\.label/,
        'context-menu items carry text labels, not just glyphs');
});
