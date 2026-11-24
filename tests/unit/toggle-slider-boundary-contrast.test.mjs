/**
 * Toggle-slider (checkbox/switch) boundary contrast regression (WCAG 2.2 SC
 * 1.4.11 — Non-text Contrast).
 *
 * `.toggle-slider` is the visual face of a native checkbox. At rest it has no
 * text and no second edge — the only boundary that identifies the control is
 * its 1px border against the `--bg-tertiary` fill it paints — so SC 1.4.11 asks
 * for at least 3:1 between that border and the fill.
 *
 * The edge used to be `var(--border)`, which against `--bg-tertiary` measures
 * 1.06–1.29:1 across the nine themes (1.06:1 in midnight). `--border-strong`
 * is not enough either (max 2.03:1, 1.13:1 in nord). `--text-muted` is the
 * lowest-contrast existing text token that clears 3:1 in every theme
 * (5.14–6.41:1). The fill and the checked state are unchanged: this is a
 * boundary-only fix.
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

/** Declaration block for the exact `.toggle-slider { ... }` rule. */
function toggleSliderRule() {
    const at = inputsCss.search(/^\.toggle-slider \{/m);
    assert.notEqual(at, -1, 'toggle-slider rule not found');
    const open = inputsCss.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < inputsCss.length; i += 1) {
        if (inputsCss[i] === '{') depth += 1;
        else if (inputsCss[i] === '}') {
            depth -= 1;
            if (depth === 0) return inputsCss.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced .toggle-slider rule');
}

const rule = toggleSliderRule();
const borderDeclaration = rule.match(/border:\s*([^;]+);/);
assert.ok(borderDeclaration, 'toggle-slider must declare a border');
const boundary = borderDeclaration[1].match(/(var\([^;)]*\))/)[1].trim();
const backgroundDeclaration = rule.match(/background:\s*([^;]+);/);
assert.ok(backgroundDeclaration, 'toggle-slider must declare a background');
const surface = backgroundDeclaration[1].match(/var\([^;)]*\)/)[0].trim();

test('toggle-slider boundary clears 3:1 against --bg-tertiary in every theme', () => {
    for (const theme of THEMES) {
        const edge = tokenLuminance(theme, boundary);
        const field = tokenLuminance(theme, surface);
        const ratio = contrast(edge, field);
        assert.ok(
            ratio >= MIN_RATIO,
            `${theme ?? 'root'} toggle-slider boundary is ${ratio.toFixed(2)}:1 on ${surface} (need >= 3:1)`,
        );
    }
});

test('toggle-slider boundary is a single theme token, not a literal or blended value', () => {
    assert.match(boundary, /^var\(--[\w-]+\)$/, `boundary must be one token, got: ${boundary}`);
    assert.doesNotMatch(boundary, /rgb\(|oklch\(|#|color-mix\(/i);
});

test('--border-strong cannot serve as the toggle-slider boundary (fails 3:1 in some themes)', () => {
    const worst = Math.min(...THEMES.map((theme) =>
        contrast(tokenLuminance(theme, 'var(--border-strong)'), tokenLuminance(theme, surface)),
    ));
    assert.ok(worst < MIN_RATIO, `--border-strong should be insufficient here, but worst case is ${worst.toFixed(2)}:1`);
});

test('toggle-slider keeps --bg-tertiary as its single-token fill', () => {
    assert.match(surface, /^var\(--bg-tertiary\)$/, `fill must stay --bg-tertiary, got: ${surface}`);
});
