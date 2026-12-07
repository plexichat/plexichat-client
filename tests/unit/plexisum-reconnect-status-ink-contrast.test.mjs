/**
 * PlexiSum offline-queue "Reconnecting…" status ink contrast regression (light theme).
 *
 * realtime.js renders the offline panel with a `<span class="poff-status
 * is-reconnecting">` while the connection is being retried. The panel is an
 * opaque `background: var(--bg-tertiary, #f5f5f5)` strip and the label is
 * 0.85rem / 600-weight small text, so it needs WCAG AA's 4.5:1 floor. The
 * rule painted it with `color: var(--accent, #4a90e2)` -- the raw accent
 * *fill* token. In the light theme --accent stays the bright mint fill
 * (oklch 78% 0.17 165deg) while --bg-tertiary is a near-white surface
 * (oklch 93%), computing to ~1.52:1 from the live tokens (OKLCH -> linear
 * sRGB -> WCAG luminance) -- far below AA.
 *
 * --accent-ink is the declared "accent used as ink" counterpart: dark themes
 * alias it to --accent unchanged, and the light theme deepens it with
 * color-mix so small text clears AA. The fix switches only this one ink
 * declaration; the opaque panel surface, border, geometry and render path are
 * untouched. Ratios are computed from the live token declarations rather than
 * hard-coded, so token drift that breaks AA fails this test.
 *
 * Distinct surface from all already-fixed contrast surfaces (PlexiSum error
 * jump ink, PlexiSum search jump ink, toast action ink, PlexiStash viewer link,
 * wizard step chip, @mention ink, pinned label / file-icon / view-toggle
 * active, breadcrumb-link hover, QR hint, reply-ref, version badge, message
 * timestamps, PlexiSum hidden sheet tab / resolved comment / presence chip /
 * filtered column header / format-btn / context-menu hover / outline active
 * ink, new-messages count, artifact label, help tooltip badge, avatar initials,
 * danger/error pills, friend action, inline code, composer/form controls,
 * tooltip, voice button, data-export badges, status-message.success, poll
 * voted badge, Univer chrome, bot-tag, reply-not-loaded, PlexiStash active tab
 * / collection / version-current / view-item, PlexiScribe findbar / ribbon-btn
 * / outline active ink, PlexiSuite workspace app chip / suite rail active):
 * none of those selectors cover `.poff-status`, and this is the offline-panel
 * reconnecting state specifically.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fixesCss = readFileSync(new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/realtime.js', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const needle = `${selector} {`;
    const idx = plain.indexOf(needle);
    assert.notEqual(idx, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', idx);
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

const PANEL = '.plexisum-offline-panel';
const BASE_STATUS = '.poff-status';
const STATUS = '.poff-status.is-reconnecting';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const panelBlock = blockFor(fixesCss, PANEL);
const baseStatusBlock = blockFor(fixesCss, BASE_STATUS);
const statusBlock = blockFor(fixesCss, STATUS);

test('reconnecting status is small text on an opaque themed panel', () => {
    assert.match(panelBlock, /background:\s*var\(--bg-tertiary/, 'the opaque panel surface is unchanged');
    assert.match(panelBlock, /font-size:\s*0\.85rem\s*;/, 'the status label is small text (< 18.66px)');
    assert.match(baseStatusBlock, /font-weight:\s*600\s*;/, 'the status label is bold small text');
    assert.match(js, /status\.className\s*=\s*`poff-status is-\$\{connection\}`/,
        'realtime.js renders the state class that exposes this rule');
    assert.match(js, /reconnecting:\s*'Reconnecting…'/,
        'the reconnecting state carries visible text, not just a glyph');
});

test('raw --accent fill ink failed AA on the light opaque surfaces', () => {
    const rawInk = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = opaqueContrast('light', rawInk, surface);
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
});

test('reconnecting status ink uses the theme-aware accent-ink token', () => {
    assert.match(statusBlock, /color:\s*var\(--accent-ink\)\s*;/,
        `${STATUS} must use the accent-text token`);
    assert.doesNotMatch(statusBlock, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the opaque light panel');
});

test('accent-ink clears AA on every light surface and themed page surface', () => {
    for (const surface of LIGHT_SURFACES) {
        const after = opaqueContrast('light', accentInk('light'), surface);
        assert.ok(after >= 4.5,
            `light on ${surface}: status ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    for (const theme of THEMES) {
        const after = opaqueContrast(theme, accentInk(theme), '--bg-primary');
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: status ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
