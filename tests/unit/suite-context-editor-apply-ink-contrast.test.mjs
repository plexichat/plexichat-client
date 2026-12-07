/**
 * PlexiSuite context-editor "Apply" ink contrast regression (light theme).
 *
 * The inline `.suite-context-editor` chip form (rendered by src/js/suite/shell.js
 * when the "chat context to restore" chip is edited) paints its 11px
 * `--text-2xs` "Apply" submit button with `color: var(--accent) !important` --
 * the raw accent *fill* token -- while the form itself is an opaque
 * `.suite-context-editor` surface (`--bg-elevated`, white in the light theme)
 * and the button adds no fill of its own (`background: transparent`). Computed
 * from the live tokens in variables.css (OKLCH -> linear sRGB -> WCAG
 * luminance), the bright mint fill lands at ~1.5:1 on the light opaque
 * surfaces, far below AA's 4.5:1 for the small "Apply" label.
 *
 * `--accent-ink` is the declared "accent used as ink" counterpart: dark themes
 * alias it to --accent unchanged, the light theme deepens it with color-mix so
 * small text clears AA. The fix switches only the ink declaration (keeping the
 * `!important` so it still wins over `.suite-context-editor button`); the
 * panel, wash, geometry and render path are untouched. Ratios are computed
 * from live token declarations, not hard-coded.
 *
 * Distinct surface from all already-fixed contrast surfaces (Suite app-picker
 * footer ink, artifact type filter ink, server invite-code text, PlexiStash
 * link value / viewer link / pinned label / file-icon / view-toggle active /
 * active tab / collection / version-current / view-item, PlexiSum reconnect
 * status / error jump / search jump / wizard step chip / hidden sheet tab /
 * resolved comment / presence chip / filtered column header / format-btn /
 * context-menu hover / outline active ink, toast action ink, @mention ink,
 * PlexiSuite breadcrumb-link hover / workspace app chip / suite rail active,
 * QR hint, reply-ref, version badge, message timestamps, new-messages count,
 * artifact label, help tooltip badge, avatar initials, danger/error pills,
 * friend action, inline code, composer/form controls, tooltip, voice button,
 * data-export badges, status-message.success, poll voted badge, Univer chrome,
 * bot-tag, reply-not-loaded, PlexiScribe findbar / ribbon-btn / outline active
 * ink): none of those selectors cover the context-editor Apply button.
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
function contrast(ink, surface) {
    const la = luminance(oklchToLinearRgb(ink));
    const lb = luminance(oklchToLinearRgb(surface));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const EDITOR = '.suite-context-editor';
const BASE_BUTTON = '.suite-context-editor button';
const APPLY = '.suite-context-editor-apply';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const editorBlock = blockFor(shellCss, EDITOR);
const baseButtonBlock = blockFor(shellCss, BASE_BUTTON);
const applyBlock = blockFor(shellCss, APPLY);

test('context editor holds an 11px Apply button on an opaque elevated form', () => {
    assert.match(editorBlock, /background:\s*var\(--bg-elevated\)\s*;/, 'the editor is an opaque elevated form');
    assert.match(baseButtonBlock, /background:\s*transparent\s*;/, 'the button adds no fill of its own');
    assert.match(baseButtonBlock, /font-size:\s*var\(--text-2xs\)\s*;/, 'the Apply label is small text (AA 4.5:1)');
    assert.match(shellJs, /form\.className\s*=\s*'suite-context-editor'/, 'the editor form is rendered');
    assert.match(shellJs, /apply\.className\s*=\s*'suite-context-editor-apply'/, 'the Apply button is rendered');
    assert.match(shellJs, /apply\.textContent\s*=\s*'Apply'/, 'the Apply button carries a text label');
    assert.match(shellJs, /form\.append\(label,\s*input,\s*apply,\s*cancel\)/, 'the Apply button is appended');
});

test('raw --accent fill ink failed AA on the light opaque surfaces', () => {
    const raw = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = contrast(raw, parseOklch(resolveToken('light', surface)));
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('Apply button uses the theme-aware accent-ink token', () => {
    assert.match(applyBlock, /color:\s*var\(--accent-ink\)\s*!important\s*;/,
        'the Apply button must use the accent-text token');
    assert.doesNotMatch(applyBlock, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the opaque form');
});

test('accent-ink clears AA on every light surface and never regresses a theme', () => {
    for (const surface of LIGHT_SURFACES) {
        const bg = parseOklch(resolveToken('light', surface));
        const after = contrast(accentInk('light'), bg);
        assert.ok(after >= 4.5,
            `light on ${surface}: Apply ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const bg = parseOklch(resolveToken(theme, '--bg-primary'));
        const after = contrast(accentInk(theme), bg);
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: Apply ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
