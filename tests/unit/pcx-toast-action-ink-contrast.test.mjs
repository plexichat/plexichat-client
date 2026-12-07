/**
 * Toast action ink contrast regression (light theme).
 *
 * toast-manager.js renders a `.pcx-toast-action` button whose visible label is
 * the caller-supplied `actionLabel`. The rule in
 * `src/css/components/states.css` painted that 12px label with
 * `color: var(--accent)` -- the raw accent *fill* token. The label sits on the
 * toast surface `var(--bg-elevated)` (set by the `.toast` base rule in
 * toast.css), which is near-white in the light theme, while `--accent` stays
 * the bright mint fill. Computed from the live tokens that pair is ~1.86:1 on
 * the toast surface -- far below WCAG AA's 4.5:1 small-text floor.
 *
 * `--accent-ink` is the declared "accent used as ink" counterpart: dark themes
 * alias it to `--accent` unchanged, and the light theme deepens it with
 * color-mix so small text clears AA. The fix switches only this one ink
 * declaration; geometry, the toast surface and the render path are untouched.
 * Ratios are computed from the live token declarations rather than hard-coded,
 * so token drift that breaks AA fails this test.
 *
 * Distinct surface from the already-fixed contrast surfaces (PlexiStash viewer
 * link, wizard step chip, @mention, pinned label, file-icon tile, view-toggle,
 * breadcrumb-root, active tab / collection / version-current / view-item,
 * PlexiSuite breadcrumb-link hover, workspace app chip, suite rail, QR hint,
 * reply-ref, version badge, message timestamps, hidden sheet tab, resolved
 * comment, presence chip, filtered column header, format-btn, context-menu
 * hover, outline active ink, new-messages count, artifact label, help tooltip
 * badge, avatar initials, danger/error pills, friend action, inline code,
 * composer/form controls, tooltip, voice button, data-export badges,
 * status-message.success, poll voted badge, Univer chrome, bot-tag,
 * reply-not-loaded, findbar/ribbon-btn/outline active ink): none of those
 * selectors cover the toast action button in states.css.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/states.css', import.meta.url), 'utf8');
const toastCss = readFileSync(new URL('../../src/css/components/toast.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const toastMgrJs = readFileSync(new URL('../../src/js/ui/toast-manager.js', import.meta.url), 'utf8');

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

const ACTION = '.pcx-toast-action';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const actionBlock = blockFor(css, ACTION);
const toastBlock = blockFor(toastCss, '.toast');

test('toast action is 12px text on the opaque toast surface', () => {
    assert.match(actionBlock, /background:\s*transparent\s*;/, 'the action inherits the toast surface');
    assert.match(actionBlock, /font-size:\s*var\(--text-xs\)\s*;/, 'the action label is small text');
    assert.match(toastBlock, /background:\s*var\(--bg-elevated\)\s*;/, 'the opaque surface token is unchanged');
    assert.ok(/oklch\(100%/.test(resolveToken('light', '--bg-elevated')),
        'light --bg-elevated is the near-white opaque toast surface');
});

test('raw --accent fill ink failed AA on the light opaque surfaces', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = opaqueContrast('light', rawInk, surface);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('toast action ink uses the theme-aware accent-ink token', () => {
    assert.match(actionBlock, /color:\s*var\(--accent-ink\)\s*;/,
        'the action must use the accent-text token');
    assert.doesNotMatch(actionBlock, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the opaque light surface');
});

test('accent-ink clears AA on every light surface and themed page surface', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = opaqueContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: action ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES) {
        const after = opaqueContrast(theme, accentInk(theme), '--bg-primary');
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: action ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});

test('toast-manager.js renders the action button and its visible label', () => {
    assert.match(toastMgrJs, /action\.className\s*=\s*['"]pcx-toast-action['"]/,
        'toast-manager.js renders the button that exposes this rule');
    assert.match(toastMgrJs, /action\.textContent\s*=\s*actionLabel/,
        'the button carries the visible action label');
});
