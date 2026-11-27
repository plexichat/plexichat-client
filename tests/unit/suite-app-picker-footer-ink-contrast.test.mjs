/**
 * PlexiSuite app-picker footer ink contrast regression (light theme).
 *
 * `.suite-app-picker-footer button` ("Suite home", rendered by
 * src/js/suite/shell.js) and the footer hover states painted small text with
 * `color: var(--accent)` -- the raw accent *fill* token -- on the opaque
 * `.suite-app-picker` surface (`--bg-elevated`, white in the light theme).
 * Computed from the live tokens in variables.css (OKLCH -> linear sRGB ->
 * WCAG luminance), the bright mint fill lands at 1.52-1.86:1 on the light
 * surfaces, far below AA's 4.5:1 for the 11px (--text-xs) footer labels.
 *
 * `--accent-ink` is the declared "accent used as ink" counterpart: dark
 * themes alias it to --accent unchanged, the light theme deepens it with
 * color-mix so small text clears AA. The fix switches only the two ink
 * declarations; the panel, wash, geometry and render path are untouched.
 * Ratios are computed from live token declarations, not hard-coded.
 *
 * Distinct surface from all already-fixed contrast surfaces (artifact type
 * filter ink, server invite-code text, PlexiStash link value / viewer link /
 * pinned label / file-icon / view-toggle active / active tab / collection /
 * version-current / view-item, PlexiSum reconnect status / error jump /
 * search jump / wizard step chip / hidden sheet tab / resolved comment /
 * presence chip / filtered column header / format-btn / context-menu hover /
 * outline active ink, toast action ink, @mention ink, PlexiSuite
 * breadcrumb-link hover / workspace app chip / suite rail active, QR hint,
 * reply-ref, version badge, message timestamps, new-messages count, artifact
 * label, help tooltip badge, avatar initials, danger/error pills, friend
 * action, inline code, composer/form controls, tooltip, voice button,
 * data-export badges, status-message.success, poll voted badge, Univer
 * chrome, bot-tag, reply-not-loaded, PlexiScribe findbar / ribbon-btn /
 * outline active ink, PlexiSuite workspace app chip / suite rail active):
 * none of those selectors cover the app-picker footer button or its hovers.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shellCss = readFileSync(new URL('../../src/css/layout/suite-shell.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const shellJs = readFileSync(new URL('../../src/js/suite/shell.js', import.meta.url), 'utf8');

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

/** Parse an `oklch(L% C hdeg)` value. */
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
function accentInk(theme, hover = false) {
    const name = hover ? '--accent-ink-hover' : '--accent-ink';
    const raw = resolveToken(theme, name);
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
function contrast(ink, surface) {
    const la = luminance(oklchToLinearRgb(ink));
    const lb = luminance(oklchToLinearRgb(surface));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const PANEL = '.suite-app-picker';
const FOOTER = '.suite-app-picker-footer';
const BUTTON = '.suite-app-picker-footer button';
const HOVER = '.suite-app-picker-footer a:hover,\n.suite-app-picker-footer button:hover';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const panelBlock = blockFor(shellCss, PANEL);
const footerBlock = blockFor(shellCss, FOOTER);
const buttonBlock = blockFor(shellCss, BUTTON);
const hoverBlock = blockFor(shellCss, HOVER);

test('app-picker footer holds small text buttons on an opaque elevated panel', () => {
    assert.match(panelBlock, /background:\s*var\(--bg-elevated\)\s*;/, 'the picker is an opaque elevated panel');
    assert.match(footerBlock, /font-size:\s*var\(--text-xs\)\s*;/, 'the footer labels are small text (AA 4.5:1)');
    assert.match(buttonBlock, /background:\s*transparent\s*;/, 'the button adds no fill of its own');
    assert.match(buttonBlock, /font:\s*inherit\s*;/, 'the button inherits the small footer type');
    assert.match(shellJs, /footer\.className\s*=\s*'suite-app-picker-footer'/, 'the footer is rendered');
    assert.match(shellJs, /home\.textContent\s*=\s*'Suite home'/, 'the button carries a text label');
    assert.match(shellJs, /footer\.append\(home,\s*settings,\s*chat\)/, 'the button is appended to the footer');
});

test('raw --accent fill ink failed AA on the light opaque surfaces', () => {
    const raw = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = contrast(raw, parseOklch(resolveToken('light', surface)));
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('footer button and hovers use the theme-aware accent-ink tokens', () => {
    assert.match(buttonBlock, /color:\s*var\(--accent-ink\)\s*;/,
        'the footer button must use the accent-text token');
    assert.match(hoverBlock, /color:\s*var\(--accent-ink-hover\)\s*;/,
        'footer hovers must use the accent-text hover token');
    for (const [name, block] of [[BUTTON, buttonBlock], [HOVER, hoverBlock]]) {
        assert.doesNotMatch(block, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
            `${name}: raw --accent is a fill colour that fails AA on the opaque panel`);
    }
});

test('accent-ink clears AA on every light surface and never regresses a theme', () => {
    for (const surface of LIGHT_SURFACES) {
        const bg = parseOklch(resolveToken('light', surface));
        for (const hover of [false, true]) {
            const after = contrast(accentInk('light', hover), bg);
            assert.ok(after >= 4.5,
                `light on ${surface}: footer ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const bg = parseOklch(resolveToken(theme, '--bg-primary'));
        const after = contrast(accentInk(theme), bg);
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: footer ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
