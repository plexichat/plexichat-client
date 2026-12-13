/**
 * PlexiStash command ribbon primary button on-accent ink fallback regression.
 *
 * `.plexistash-command.is-primary` (and its hover state) paint the themed
 * `--accent` fill (hover: `--accent-strong`, which no theme declares, so
 * it falls back to `--accent`), so their ink must be the canonical
 * on-accent ink (`--color-primary-contrast`, black in every theme). The
 * rules declared that token with a `#fff` fallback: if the token were
 * absent, white ink would sit at 1.69:1-2.92:1 on the accent fill in
 * every theme, below WCAG AA's 4.5:1 for the command label. Both rules
 * now fall back to `#000`, the same luminance as the token itself, which
 * clears AA on the fill in every theme. This is the remaining
 * toolbar/ribbon primary accent surface after the suite ribbon fix
 * (`.suite-ribbon-btn.is-primary`) and the PlexiScript toolbar fix.
 * Ratios are computed from the live tokens in variables.css, not
 * hard-coded. Scalar CSS-text + numeric assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const stashCss = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url), 'utf8');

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

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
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

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const plain = stashCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        assert.notEqual(at, -1, `${selector} not found in plexistash.css`);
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
    throw new Error(`${selector} not found in plexistash.css`);
}

const BLACK = { L: 0, C: 0, h: 0 };
const WHITE = { L: 1, C: 0, h: 0 };

test('primary command button keeps a dark fallback on the accent fill, not white', () => {
    const resting = ruleFor('.plexistash-command.is-primary');
    assert.match(resting, /background:\s*var\(--accent\);/,
        'the resting primary fill must stay the themed --accent');
    assert.match(resting, /color:\s*var\(--color-primary-contrast,\s*#000\);/,
        'the resting primary ink must fall back to black');
    assert.doesNotMatch(resting, /color:[^;]*(#fff\b|white\b)/i,
        'a white fallback on the accent fill must not return');
});

test('primary command hover keeps a dark fallback on the accent fill', () => {
    const hover = ruleFor('.plexistash-command.is-primary:hover');
    assert.match(hover, /background:\s*var\(--accent-strong,\s*var\(--accent\)\);/,
        'the hover primary fill must stay --accent-strong falling back to --accent');
    assert.match(hover, /color:\s*var\(--color-primary-contrast,\s*#000\);/,
        'the hover primary ink must fall back to black');
    assert.doesNotMatch(hover, /color:[^;]*(#fff\b|white\b)/i,
        'a white fallback on the accent fill must not return');
});

test('white fallback ink failed AA on the accent fill in every theme (non-vacuity)', () => {
    for (const theme of THEMES) {
        const fill = parseOklch(resolveToken(theme, '--accent'));
        const ratio = contrast(WHITE, fill);
        assert.ok(ratio < 4.5,
            `expected white to fail AA on ${theme} --accent, got ${ratio.toFixed(2)}:1`);
    }
});

test('black fallback clears AA on the primary fills in every theme', () => {
    for (const theme of THEMES) {
        // Resting fill is --accent; hover fill is --accent-strong, declared
        // by no theme, so it resolves to --accent (asserted above via the
        // var() fallback). Include --accent-hover as the neighbouring
        // themed accent tone for margin.
        for (const token of ['--accent', '--accent-hover']) {
            const fill = parseOklch(resolveToken(theme, token));
            const ratio = contrast(BLACK, fill);
            assert.ok(ratio >= 4.5,
                `expected black to clear AA on ${theme} ${token}, got ${ratio.toFixed(2)}:1`);
        }
    }
});
