/**
 * New-messages count badge contrast regression.
 *
 * `.new-messages-count` is the unread-count pill on the "Scroll to bottom"
 * affordance - an 11px bold count on the --accent fill. It used to paint that
 * count with literal `white`, which measured 1.84-3.56:1 across every theme
 * (all below WCAG AA's 4.5:1 for small text). The sibling unread badges
 * (.unread-count-badge, .avatar-initials) already use the label-on-accent
 * token for exactly this job; this badge was the last one still hardcoded.
 *
 * Ratios are computed from the token values in variables.css, so a future
 * token drift that breaks AA fails this test. No DOM/deep-diff: scalar CSS
 * attribute assertions + OKLCH -> linear sRGB -> WCAG contrast math only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const messagesCss = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** Read a token's raw declaration from a theme block, falling back to :root. */
function token(name, block) {
    const src = block || variablesCss;
    const m = src.match(new RegExp(`${name}:\\s*([^;]+);`));
    if (m) return m[1].trim();
    if (block) {
        const root = variablesCss.match(new RegExp(`${name}:\\s*([^;]+);`));
        assert.ok(root, `missing token: ${name}`);
        return root[1].trim();
    }
    assert.fail(`missing token: ${name}`);
}

function themeBlock(theme) {
    const m = variablesCss.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`));
    if (!m) return null; // inherits :root
    return m[1];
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

function luminance(oklch) {
    const [r, g, b] = oklchToLinearRgb(oklch);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Declaration block for .new-messages-count (comments stripped). */
function badgeBlock() {
    const plain = messagesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf('.new-messages-count {');
    assert.notEqual(start, -1, 'missing .new-messages-count rule');
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    return plain.slice(open + 1, close);
}

const THEMES = ['root', 'dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord', 'light'];
const white = { L: 1, C: 0, h: 0 };
const contrastInk = parseOklch(token('--color-primary-contrast'));

test('new-messages count no longer uses literal white ink', () => {
    assert.doesNotMatch(badgeBlock(), /color:\s*white\s*;/);
});

test('new-messages count uses the label-on-accent contrast token', () => {
    assert.match(badgeBlock(), /color:\s*var\(--color-primary-contrast\)\s*;/);
});

test('badge keeps its accent fill and pill geometry', () => {
    const b = badgeBlock();
    assert.match(b, /background:\s*var\(--accent\)\s*;/);
    assert.match(b, /min-width:\s*18px\s*;/);
    assert.match(b, /border-radius:\s*10px\s*;/);
});

test('literal white on accent failed AA in every theme', () => {
    for (const t of THEMES) {
        const fill = parseOklch(token('--accent', themeBlock(t)));
        const ratio = contrast(white, fill);
        assert.ok(ratio < 4.5, `${t}: white-on-accent ${ratio.toFixed(2)}:1 unexpectedly passed AA`);
    }
});

test('contrast token clears AA on accent in every theme', () => {
    for (const t of THEMES) {
        const fill = parseOklch(token('--accent', themeBlock(t)));
        const ratio = contrast(contrastInk, fill);
        assert.ok(ratio >= 4.5, `${t}: contrast ink on accent only ${ratio.toFixed(2)}:1`);
    }
});
