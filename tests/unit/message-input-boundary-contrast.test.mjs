/**
 * Message-input boundary contrast regression (WCAG 2.2 SC 1.4.11 — Non-text
 * Contrast).
 *
 * `.input-wrapper` is the app's message input field (the channel composer on
 * layouts that use the single-row input). It sits on --bg-secondary and its
 * *only* identifying boundary is the 1px border around it — there is no shadow
 * and no second edge in the resting state. SC 1.4.11 asks for at least 3:1
 * between that boundary and the adjacent surface.
 *
 * The edge used to be `var(--border)`, which against --bg-secondary is
 * 1.08–1.58:1 across the nine themes — the field is barely distinguishable
 * from its own background. `--border-strong` is not enough either (max
 * 2.48:1, and only 1.36:1 in nord). `--text-muted` is the lowest-contrast
 * existing token that clears 3:1 in every theme (5.25–7.44:1). The fill is
 * unchanged: this is a boundary-only fix.
 *
 * This test computes the ratio from variables.css (OKLCH -> linear sRGB ->
 * WCAG luminance), in every theme, and requires a single theme token for the
 * edge so no hard-coded colour can creep back in. It reads stylesheets as
 * text only — no DOM, no happy-dom deep diff, scalar/boolean assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const inputsCss = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const nextCss = readFileSync(
    new URL('../../src/css/themes/next.css', import.meta.url),
    'utf8',
);

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const MIN_RATIO = 3;

/** Parse `oklch(L% C hdeg)` (and unitless-L variants) into { L, C, h }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / (m[2] === '%' ? 100 : 1), C: Number(m[3]), h: Number(m[4]) };
}

/** The CSS text of one theme block (or the whole root palette when null). */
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
    const sections = [themeSection(theme), themeSection(null)];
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

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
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

const clamp = (x) => Math.min(1, Math.max(0, x));

/** WCAG relative luminance of a var() token value. */
function tokenLuminance(theme, value) {
    const alias = value.match(/var\(([^,)]+)\)/);
    assert.ok(alias, `unsupported boundary declaration: ${value}`);
    const [r, g, b] = oklchToLinearRgb(parseOklch(resolveToken(theme, alias[1])));
    return 0.2126 * clamp(r) + 0.7152 * clamp(g) + 0.0722 * clamp(b);
}

function contrast(a, b) {
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Declaration block for the exact `.input-wrapper { ... }` rule. */
function messageInputRule() {
    const at = inputsCss.indexOf('.input-wrapper {');
    assert.notEqual(at, -1, 'message-input rule not found');
    const open = inputsCss.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < inputsCss.length; i += 1) {
        if (inputsCss[i] === '{') depth += 1;
        else if (inputsCss[i] === '}') {
            depth -= 1;
            if (depth === 0) return inputsCss.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced .input-wrapper rule');
}

const rule = messageInputRule();
const borderDeclaration = rule.match(/border:\s*([^;]+);/);
assert.ok(borderDeclaration, 'message input must declare a border');
const boundary = borderDeclaration[1].match(/(color-mix\([^;]*\)|var\([^;)]*\))/)[1].trim();
const backgroundDeclaration = rule.match(/background:\s*([^;]+);/);
assert.ok(backgroundDeclaration, 'message input must declare a background');
const surface = backgroundDeclaration[1].match(/var\([^;)]*\)/)[0].trim();

test('message-input boundary clears 3:1 against --bg-secondary in every theme', () => {
    for (const theme of THEMES) {
        const edge = tokenLuminance(theme, boundary);
        const field = tokenLuminance(theme, surface);
        const ratio = contrast(edge, field);
        assert.ok(
            ratio >= MIN_RATIO,
            `${theme ?? 'root'} message-input boundary is ${ratio.toFixed(2)}:1 on ${surface} (need >= 3:1)`,
        );
    }
});

test('message-input boundary is a single theme token, not a literal or blended value', () => {
    assert.match(boundary, /^var\(--[\w-]+\)$/, `boundary must be one token, got: ${boundary}`);
    assert.doesNotMatch(boundary, /rgb\(|oklch\(|#|color-mix\(/i);
});

test('--border-strong cannot serve as the boundary (fails 3:1 in some themes)', () => {
    const worst = Math.min(...THEMES.map((theme) =>
        contrast(tokenLuminance(theme, 'var(--border-strong)'), tokenLuminance(theme, surface)),
    ));
    assert.ok(worst < MIN_RATIO, `--border-strong should be insufficient here, but worst case is ${worst.toFixed(2)}:1`);
});

test('theme-next override does not restore the low-contrast boundary', () => {
    const at = nextCss.indexOf('body.theme-next .input-wrapper {');
    assert.notEqual(at, -1, 'theme-next message-input override not found');
    const open = nextCss.indexOf('{', at);
    let depth = 0;
    let block = '';
    for (let i = open; i < nextCss.length; i += 1) {
        if (nextCss[i] === '{') depth += 1;
        else if (nextCss[i] === '}') {
            depth -= 1;
            if (depth === 0) { block = nextCss.slice(open + 1, i); break; }
        }
    }
    const override = block.match(/border:\s*([^;]+);/);
    assert.ok(override, 'theme-next message-input override must declare a border');
    // Its background is a translucent blend over an unknown backdrop, so the
    // 9-theme ratio check above cannot cover it; require the same escaping
    // single token so the override cannot reintroduce --border.
    assert.match(override[1], /^1px solid var\(--[\w-]+\)$/, `theme-next boundary must be one token, got: ${override[1]}`);
    assert.doesNotMatch(override[1], /--border\)/, 'theme-next must not restore --border');
});
