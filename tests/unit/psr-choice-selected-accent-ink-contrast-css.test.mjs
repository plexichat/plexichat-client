/**
 * PlexiSum conflict-choice white-on-accent ink contrast regression.
 *
 * Audit of remaining white-on-accent selected states after the mention
 * fix (97d00c3b) found `.psr-choice.is-active` in
 * suite-workspace-fixes.css: `background: var(--accent, #4a90e2);
 * color: var(--bg-primary, #fff);`. --bg-primary is the page surface,
 * not an on-accent ink: it is near-white in the light theme
 * (oklch(97% ...)), so the 0.8rem (12.8px) Yours/Server/Both label sat
 * at 1.75:1 on the --accent fill in light -- below WCAG AA's 4.5:1 for
 * small text. The #fff fallback was worse still, 1.72:1 to 2.34:1 in
 * every theme. (The dark themes only passed by accident, because their
 * --bg-primary is near-black.)
 *
 * The selected choice now uses the canonical on-accent ink
 * (--color-primary-contrast, black; #000 fallback for standalone loads
 * without variables.css), >= 8.99:1 on every themed accent fill -- the
 * same token the selected mention row and server item already use on
 * this fill. Fill and the inset shape cue are unchanged.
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
const fixesCss = readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url), 'utf8');
const conflictJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace-conflict.js', import.meta.url), 'utf8');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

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
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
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

/** Declaration body for an exact selector prelude (comments stripped). */
function ruleFor(selector) {
    const plain = fixesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(plain[prev])) prev -= 1;
        if (plain[prev] === ',') continue;
        const open = plain.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in suite-workspace-fixes.css`);
}

test('conflict resolver still emits is-active choice buttons (non-vacuity)', () => {
    assert.equal(conflictJs.includes("button.classList.toggle('is-active', active);"), true,
        'JS still toggles .is-active on the choice buttons');
    assert.equal(/font-size:\s*0\.8rem\s*;/.test(ruleFor('.psr-choice')), true,
        'the label is 0.8rem small text, so AA requires 4.5:1');
});

test('selected choice uses the canonical on-accent ink, not --bg-primary/white', () => {
    const body = ruleFor('.psr-choice.is-active');
    assert.equal(body.includes('background: var(--accent, #4a90e2);'), true,
        'the accent fill must stay untouched');
    assert.match(body, /color:\s*var\(--color-primary-contrast,\s*#000\)\s*;/,
        'ink must be the on-accent token with an AA-safe black fallback');
    assert.equal(body.includes('var(--bg-primary'), false,
        'the theme-flipping surface token must not be the ink');
    assert.equal(/color:\s*(white|#fff\b|#ffffff)/i.test(body), false,
        'literal white must not return as the selected ink');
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

test('the old --bg-primary ink really did fail in the light theme (non-vacuity)', () => {
    const accent = parseOklch(resolveToken('light', '--accent'));
    const oldInk = parseOklch(resolveToken('light', '--bg-primary'));
    assert.ok(contrast(oldInk, accent) < 4.5,
        'light-theme --bg-primary on --accent must be the failing case this fixes');
});
