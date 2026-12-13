/**
 * Slash-command selected-row white-on-accent ink contrast regression.
 *
 * Audit of remaining white-on-accent selected states after the psr-choice
 * fix (584c3b08) found the runtime-injected slash menu rule in
 * listeners-composer.js: `.slash-command-menu .autocomplete-item.selected
 * { background: var(--accent); color: white; ... }`. The style element is
 * appended to <head> at import, after the bundled stylesheet, so its
 * declarations win the equal-specificity tie against the messages.css
 * `.selected` wash. The row carries the command name (.95em, weight 600)
 * and its description (.8em at .7 opacity), inheriting this ink with no
 * override: white on --accent measures 1.71:1 (nord) to 2.76:1 (forest)
 * across themes -- below WCAG AA's 4.5:1 for small text in every theme.
 *
 * The selected row now uses the canonical on-accent ink
 * (--color-primary-contrast, black), 7.60:1 to 12.25:1 on every themed
 * accent fill -- the same token the selected mention row and conflict
 * choice already use on this fill. The accent fill and the inset bar
 * shape cue are unchanged; the bar fallback is #000 so the cue keeps its
 * contrast if the token is ever absent.
 *
 * Ratios are computed from the live tokens in variables.css, not
 * hard-coded, so future token drift fails here. Scalar CSS-text +
 * numeric assertions only -- no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const composerJs = readFileSync(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SELECTOR = '.slash-command-menu .autocomplete-item.selected';

/** Declaration block for one [data-theme="..."] selector (comments stripped). */
function themeBlock(theme) {
    const plain = variablesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `[data-theme="${theme}"] {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced theme block: ${theme}`);
    return plain.slice(open + 1, close);
}

/** Resolve a token in a theme, following var() aliases, theme block then :root. */
function resolveToken(theme, name) {
    const blocks = theme ? [themeBlock(theme), variablesCss] : [variablesCss];
    const read = (n) => {
        for (const block of blocks) {
            const m = block.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = read(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = read(inner[1].trim());
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    return [
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_,
    ];
}

/** WCAG relative luminance of an OKLCH color (linear RGB, no gamma). */
function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Declaration body of the injected selected rule (brace-balanced). */
function selectedRule() {
    const marker = `${SELECTOR} {`;
    const at = composerJs.indexOf(marker);
    assert.notEqual(at, -1, 'injected selected rule not found');
    const open = composerJs.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < composerJs.length; i += 1) {
        if (composerJs[i] === '{') depth += 1;
        else if (composerJs[i] === '}') {
            depth -= 1;
            if (depth === 0) return composerJs.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${SELECTOR}`);
}

test('composer still emits selected slash rows with name/description text (non-vacuity)', () => {
    assert.equal(composerJs.includes("classList.toggle('selected'"), true,
        'JS still toggles .selected on the slash rows');
    assert.equal(composerJs.includes('slash-command-name'), true,
        'rows still render the command-name text node');
    assert.equal(composerJs.includes('slash-command-desc'), true,
        'rows still render the command-description text node');
    assert.equal(/\.slash-command-name\s*\{[^}]*font-size:\s*\.95em/.test(composerJs), true,
        'the name is .95em small text, so AA requires 4.5:1');
});

test('selected row uses the canonical on-accent ink, not white', () => {
    const body = selectedRule();
    assert.equal(body.includes('background: var(--accent);'), true,
        'the accent fill must stay untouched');
    assert.match(body, /color:\s*var\(--color-primary-contrast\)\s*;/,
        'ink must be the on-accent token');
    assert.doesNotMatch(body, /color:\s*(white|#fff\b|#ffffff)\b/i,
        'literal white must not return as the selected ink');
    assert.match(body, /box-shadow:\s*inset 3px 0 0 var\(--color-primary-contrast,\s*#000\)\s*;/,
        'the shape-cue bar keeps an AA-safe black fallback');
});

test('on-accent ink clears AA on the accent fill in every theme', () => {
    for (const theme of THEMES) {
        const accent = parseOklch(resolveToken(theme, '--accent'));
        const ink = parseOklch(resolveToken(theme, '--color-primary-contrast'));
        const ratio = contrast(ink, accent);
        assert.ok(ratio >= 4.5,
            `${theme}: on-accent ink on --accent is ${ratio.toFixed(2)}:1, below AA 4.5:1`);
    }
});

test('the old white ink really did fail on the accent fill (non-vacuity)', () => {
    // Relative luminance of literal white is 1.0 by definition.
    for (const theme of THEMES) {
        const accent = parseOklch(resolveToken(theme, '--accent'));
        const la = luminance(accent);
        const ratio = (1.0 + 0.05) / (la + 0.05);
        assert.ok(ratio < 4.5,
            `${theme}: white on --accent is ${ratio.toFixed(2)}:1, expected the failing case this fixes`);
    }
});
