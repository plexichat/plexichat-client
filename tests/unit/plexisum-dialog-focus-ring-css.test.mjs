/**
 * PlexiSum dialog keyboard focus rings must be theme-aware and inset.
 *
 * `.plexisum-local-viewer`, `.plexisum-import-dialog`, `.plexisum-export-dialog`
 * and `.pssh-dialog` draw their descendant `:focus-visible` marker with
 * `outline: 2px solid var(--accent, #4a90e2)` and a +2px offset. --accent is
 * the pale mint *fill* token: ~1.86:1 on the near-white light-theme dialog
 * surface, below WCAG 1.4.11's 3:1 floor for a non-text focus indicator.
 * --ring aliases --accent in the dark themes and deepens to --accent-ink in
 * the light theme. The export and shortcut dialogs are `overflow-y: auto`
 * scrollports (88vh cap), so the outer outline was also clipped at the
 * scroll edges; an inset offset keeps the ring inside the focused element.
 *
 * Reads the fixes stylesheet from the working tree (the file being changed)
 * and the theme tokens from the committed variables.css blob, so other
 * sessions' uncommitted token edits cannot skew the contrast math. Scalar
 * string/numeric assertions only - no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const FIXES = readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const VARIABLES = execFileSync(
    'git',
    ['cat-file', 'blob', 'HEAD:src/css/base/variables.css'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);

const FOCUS_GROUP = '.plexisum-local-viewer :focus-visible,';

/** Body of the balanced declaration block opened by the matched selector. */
function ruleBody(source, anchor) {
    const at = source.indexOf(anchor);
    assert.notEqual(at, -1, `missing rule: ${anchor}`);
    const open = source.indexOf('{', at);
    assert.notEqual(open, -1, `missing declaration block: ${anchor}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced declaration block: ${anchor}`);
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
    const read = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`(?:^|\\n)\\s*${n}:\\s*([^;]+);`));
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

function luminance(lin) {
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(ink, surface) {
    const a = luminance(oklchToLinearRgb(ink));
    const b = luminance(oklchToLinearRgb(surface));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const focusBlock = ruleBody(FIXES, FOCUS_GROUP);
const lightSurface = parseOklch(resolveToken('light', '--bg-secondary'));

test('the export and shortcut dialogs are capped scroll containers', () => {
    for (const selector of ['.plexisum-export-dialog {', '.pssh-dialog {']) {
        const body = ruleBody(FIXES, selector);
        assert.match(body, /overflow-y:\s*auto\s*;/, `${selector} must scroll`);
        assert.match(body, /background:\s*var\(--bg-secondary/, `${selector} surface`);
    }
});

test('raw --accent fill failed the 3:1 non-text floor on the light dialog', () => {
    const before = contrast(parseOklch(resolveToken('light', '--accent')), lightSurface);
    assert.ok(before < 3, `light ring in raw --accent was ${before.toFixed(2)}:1 (expected < 3)`);
});

test('the dialog focus ring uses the theme-aware --ring token at 2px', () => {
    assert.match(focusBlock, /outline:\s*2px solid var\(--ring,\s*var\(--accent,\s*#4a90e2\)\)\s*;/);
    assert.doesNotMatch(focusBlock, /outline:\s*2px solid var\(--accent[,)]/);
});

test('the ring is inset so a scrollport cannot clip it', () => {
    assert.match(focusBlock, /outline-offset:\s*-2px\s*;/);
    assert.doesNotMatch(focusBlock, /outline-offset:\s*\d+px\s*;/);
});

test('theming clears 3:1 in light and preserves the dark accent appearance', () => {
    const after = contrast(ringInk('light'), lightSurface);
    assert.ok(after >= 3, `light --ring focus ring was ${after.toFixed(2)}:1 (expected >= 3)`);
    assert.deepEqual(ringInk('dark'), parseOklch(resolveToken('dark', '--accent')));
});
