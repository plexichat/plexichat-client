/**
 * Shared dialog/prompt text inputs: boundary contrast
 * (WCAG 2.2 SC 1.4.11 - Non-text Contrast).
 *
 * `.pcx-dialog-input-form` (confirm-with-input) and `.pcx-prompt-form`
 * (showPrompt) are the app's inline dialog field groups: label, text input and
 * an inline error region. The input's `--bg-tertiary` fill is only
 * ~1.02-1.23:1 against the dialog panel (`--bg-elevated`), so the 1px border
 * is the *only* thing that identifies the field. It used `var(--border)`,
 * which measures 1.06-1.29:1 against that fill in the nine themes - far below
 * the 3:1 SC 1.4.11 asks for. The common form controls in inputs.css already
 * settled this exact question with `--text-muted` (5.14-6.41:1); these two
 * shared fields were missed.
 *
 * This test computes the ratio from variables.css (OKLCH -> linear sRGB ->
 * WCAG luminance), in every theme, so a future palette change cannot quietly
 * reintroduce a low-contrast edge. It reads stylesheets as text only - no
 * DOM, no happy-dom deep diff, scalar/boolean assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const MIN_RATIO = 3;

const cases = [
    {
        file: '../../src/css/components/dialog-stack.css',
        base: '.pcx-dialog-input',
        invalid: ".pcx-dialog-input[aria-invalid='true']",
    },
    {
        file: '../../src/css/components/modals.css',
        base: '.pcx-prompt-input',
        invalid: ".pcx-prompt-input[aria-invalid='true']",
    },
];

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

/** WCAG relative luminance of a `var(--token)` reference. */
function tokenLuminance(theme, value) {
    const alias = value.match(/var\(([^,)]+)\)/);
    assert.ok(alias, `unsupported boundary declaration: ${value}`);
    const [r, g, b] = oklchToLinearRgb(parseOklch(resolveToken(theme, alias[1])));
    return 0.2126 * clamp(r) + 0.7152 * clamp(g) + 0.0722 * clamp(b);
}

function contrast(a, b) {
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Declaration block of an exact `selector { ... }` rule. */
function ruleBody(css, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(css);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule`);
    return m[1];
}

for (const { file, base, invalid } of cases) {
    const css = readFileSync(new URL(file, import.meta.url), 'utf8');

    test(`${base}: the boundary clears 3:1 against the field surface in every theme`, () => {
        const body = ruleBody(css, base);
        assert.match(body, /background:\s*var\(--bg-tertiary\b/, 'the contrast check assumes the tertiary fill');
        const border = /border:\s*1px solid\s+(var\([^)]+\))\s*;/.exec(body);
        assert.ok(border, 'expected a `1px solid <token>` boundary');
        assert.equal(
            border[1],
            'var(--text-muted)',
            'use the same contrast-safe boundary token as the other form controls',
        );
        for (const theme of THEMES) {
            const ratio = contrast(
                tokenLuminance(theme, border[1]),
                tokenLuminance(theme, 'var(--bg-tertiary)'),
            );
            assert.ok(
                ratio >= MIN_RATIO,
                `${theme ?? 'root'}: boundary is ${ratio.toFixed(2)}:1, below ${MIN_RATIO}:1`,
            );
        }
    });

    test(`${base}: the fill alone does not identify the field`, () => {
        for (const theme of THEMES) {
            const ratio = contrast(
                tokenLuminance(theme, 'var(--bg-tertiary)'),
                tokenLuminance(theme, 'var(--bg-elevated)'),
            );
            assert.ok(
                ratio < MIN_RATIO,
                `${theme ?? 'root'}: fill vs panel is already ${ratio.toFixed(2)}:1; the border test could be relaxed`,
            );
        }
    });

    test(`${base}: the invalid state keeps its dashed danger cue`, () => {
        const body = ruleBody(css, invalid);
        assert.match(body, /border-color:\s*var\(--danger\)\s*;/);
        assert.match(body, /outline:\s*1px dashed var\(--danger\)\s*;/);
        assert.match(body, /outline-offset:\s*1px\s*;/);
    });
}
