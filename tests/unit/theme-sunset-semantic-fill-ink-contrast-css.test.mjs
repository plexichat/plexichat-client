/**
 * Sunset semantic-fill ink contrast regression.
 *
 * Audit of the remaining sunset token pairs after the accent-ink lift
 * (70%/65%): every text/semantic ink token (--text-primary,
 * --text-secondary, --text-muted, --accent-ink(-hover), --success, --good,
 * --warning, --error, --danger, --danger-hover) clears WCAG AA on every
 * sunset surface, and black --color-primary-contrast clears AA on both
 * sunset accent fills. The worst *real* failure left was not a sunset
 * token but a consumer pair: the bot interaction buttons
 * `.interaction-button.style-3` / `.style-4` in features/messages.css
 * painted their labels literal `white` on the --success / --danger fills.
 * Sunset inherits the :root semantic fills (74% / 66% lightness), where
 * white sits at 2.15:1 on success and 3.43:1 on danger -- below AA for
 * the button labels.
 *
 * Both rules now bind the label ink to --bg-primary, the theme-aware page
 * ink .btn-success / .btn-accept already use on these fills: near-black
 * on the dark-theme fills (sunset: 9.58:1 on success, 6.00:1 on danger)
 * and near-white on the light theme's darkened fills. Ratios are computed
 * from the live tokens in variables.css, not hard-coded. Scalar CSS-text
 * + numeric assertions only -- no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const messagesCss = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');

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

/** Declaration body for an exact selector in messages.css (comments stripped). */
function ruleFor(selector) {
    const plain = messagesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];
const WHITE = { L: 1, C: 0, h: 0 };

test('sunset text and semantic inks clear AA on every sunset surface', () => {
    const inks = ['--text-primary', '--text-secondary', '--text-muted',
        '--accent-ink', '--accent-ink-hover', '--success', '--good',
        '--warning', '--error', '--danger', '--danger-hover'];
    for (const token of inks) {
        const ink = parseOklch(resolveToken('sunset', token));
        for (const surface of SURFACES) {
            const bg = parseOklch(resolveToken('sunset', surface));
            const ratio = contrast(ink, bg);
            assert.ok(ratio >= 4.5,
                `${token} on sunset ${surface} failed AA: ${ratio.toFixed(2)}:1`);
        }
    }
});

test('semantic interaction buttons bind label ink to --bg-primary, not white', () => {
    const success = ruleFor('.interaction-button.style-3');
    assert.match(success, /background:\s*var\(--success\)\s*;/);
    assert.match(success, /color:\s*var\(--bg-primary\)\s*;/);
    assert.doesNotMatch(success, /\bwhite\b/i);
    const danger = ruleFor('.interaction-button.style-4');
    assert.match(danger, /background:\s*var\(--danger\)\s*;/);
    assert.match(danger, /color:\s*var\(--bg-primary\)\s*;/);
    assert.doesNotMatch(danger, /\bwhite\b/i);
});

test('the previous white label ink failed AA on the sunset semantic fills (non-vacuity)', () => {
    for (const fill of ['--success', '--danger']) {
        const ratio = contrast(WHITE, parseOklch(resolveToken('sunset', fill)));
        assert.ok(ratio < 4.5,
            `expected white to fail AA on sunset ${fill}, got ${ratio.toFixed(2)}:1`);
    }
});

test('--bg-primary label ink clears AA on the semantic fills in sunset and every theme', () => {
    for (const theme of [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord']) {
        const ink = parseOklch(resolveToken(theme, '--bg-primary'));
        for (const fill of ['--success', '--danger']) {
            const ratio = contrast(ink, parseOklch(resolveToken(theme, fill)));
            assert.ok(ratio >= 4.5,
                `--bg-primary on ${theme ?? 'root'} ${fill} failed AA: ${ratio.toFixed(2)}:1`);
        }
    }
});
