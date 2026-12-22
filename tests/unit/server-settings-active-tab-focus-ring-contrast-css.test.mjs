/**
 * Keyboard focus ring on the *selected* server-settings tab must be visible.
 *
 * In modules/servers/parts/server-settings-tabs.js the rail tabs are
 * role="tab" controls with a roving tabindex: the selected tab is the only
 * document Tab stop. layout/sidebar.css marks keyboard focus with an inset
 * 2px ring (an outward ring would be painted over by the 2px-packed active
 * sibling). On the active tab that ring used `var(--ring, var(--accent))`,
 * but --ring aliases --accent in every dark theme and the active tab's fill
 * *is* --accent: the ring was painted in the exact colour of the surface
 * under it, 1.00:1 (WCAG 1.4.11 asks 3:1 for a focus indicator). Only the
 * light theme, where --ring is the deepened --accent-ink, had a visible
 * ring (4.16:1). The rule now uses --color-primary-contrast, the on-accent
 * ink the label already consumes and the AA pair for this fill in every
 * theme.
 *
 * Scalar CSS-token + numeric contrast assertions only - no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const SIDEBAR = strip(read('../../src/css/layout/sidebar.css'));
const VARIABLES = read('../../src/css/base/variables.css');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const DARK_THEMES = THEMES.filter((t) => t !== 'light');

/** Body of the balanced declaration block opened by `selector`. */
function ruleBody(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced rule: ${selector}`);
}

function themeSection(theme) {
    if (theme === null) return VARIABLES;
    const start = VARIABLES.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = VARIABLES.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

/** Resolve a token in a theme, following var() aliases, falling back to :root. */
function resolveToken(theme, name) {
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
    const readToken = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`(?:^|\\n)\\s*${n}:\\s*([^;]+);`));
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

function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** --ring is a plain OKLCH alias, or the light-theme color-mix deepening. */
function ringInk(theme) {
    const raw = resolveToken(theme, '--ring');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected --ring mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const accent = parseOklch(resolveToken(theme, '--accent'));
    return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
}

function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
}
const luminance = (lin) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
function contrast(ink, surface) {
    const a = luminance(oklchToLinearRgb(ink));
    const b = luminance(oklchToLinearRgb(surface));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const ACTIVE = ruleBody(SIDEBAR, '.server-settings-nav .settings-tab.active');
const ACTIVE_FOCUS = ruleBody(SIDEBAR, '.server-settings-nav .settings-tab.active:focus-visible');

test('the selected rail tab is the accent-filled roving tab stop', () => {
    assert.match(ACTIVE, /background:\s*var\(--accent\)\s*;/,
        'the active tab carries the opaque accent fill the ring is drawn on');
    assert.match(ACTIVE, /color:\s*var\(--color-primary-contrast\)\s*;/,
        'its label already uses the on-accent ink');
});

test('the active focus ring uses the on-accent ink, not a fill alias', () => {
    const ring = ACTIVE_FOCUS.match(/inset 0 0 0 2px var\((--[\w-]+)\)/);
    assert.ok(ring, `no ring token in: ${ACTIVE_FOCUS}`);
    assert.equal(ring[1], '--color-primary-contrast',
        'the marker must be painted in an ink that contrasts with the accent fill');
    assert.doesNotMatch(ACTIVE_FOCUS, /0 0 0 2px var\(--(?:ring|accent)[,)]/,
        '--ring aliases --accent in dark themes, which is the fill itself');
    assert.match(ACTIVE_FOCUS, /inset 3px 0 0 currentcolor/,
        'the selection bar is restated first so the ring does not clobber it');
});

test('the old --ring marker was invisible on the active fill in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        const before = contrast(ringInk(theme), parseOklch(resolveToken(theme, '--accent')));
        assert.ok(before < 3, `${theme}: --ring on the active fill was ${before.toFixed(2)}:1 (expected < 3)`);
    }
});

test('the on-accent marker clears the 3:1 non-text floor in all eight themes', () => {
    const ink = parseOklch(resolveToken('dark', '--color-primary-contrast'));
    for (const theme of THEMES) {
        const after = contrast(ink, parseOklch(resolveToken(theme, '--accent')));
        assert.ok(after >= 3, `${theme}: on-accent focus ring was ${after.toFixed(2)}:1 (expected >= 3)`);
    }
});
