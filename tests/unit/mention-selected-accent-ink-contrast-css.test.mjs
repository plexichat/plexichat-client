/**
 * Mention-selected white-on-accent ink contrast regression.
 *
 * Audit after the sunset accent lift: literal white ink on semantic
 * fills fails wherever the fill is a light dark-theme tone. The worst
 * *real* remaining case was `.mention-item.selected` in mentions.css:
 * `background: var(--accent); color: white;` with no overriding ink on
 * the `.mention-username` label inside it. White on the themed
 * --accent fills lands at 1.69:1 (nord) through 2.92:1 (sunset) --
 * below WCAG AA's 4.5:1 for the 14px suggestion text in every theme,
 * and below even the 3:1 large-text floor in most. (Neighbouring
 * white-on-accent avatar rules are not counted: their initials spans
 * carry their own --color-primary-contrast ink, and reader avatars
 * repaint the fill inline.)
 *
 * The selected row now uses the canonical on-accent ink
 * (--color-primary-contrast, black), which clears AA on every themed
 * accent fill (worst case sunset, 7.18:1) -- the same token the avatar
 * initials and unread badges use on this fill.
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
const mentionsCss = readFileSync(
    new URL('../../src/css/components/mentions.css', import.meta.url), 'utf8');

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

/** Body of the accent-filled `.mention-item.selected` rule. */
function accentSelectedRule() {
    const plain = mentionsCss.replace(/\/\*[\s\S]*?\*\//g, '');
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf('.mention-item.selected {', from);
        if (at === -1) break;
        from = at + 1;
        const open = plain.indexOf('{', at);
        const close = plain.indexOf('}', open);
        const body = plain.slice(open + 1, close);
        if (body.includes('var(--accent)')) return body;
    }
    throw new Error('accent .mention-item.selected rule not found');
}

const WHITE = { L: 1, C: 0, h: 0 };

test('selected mention row binds ink to the on-accent token, not literal white', () => {
    const sel = accentSelectedRule();
    assert.match(sel, /background:\s*var\(--accent\);/);
    assert.match(sel, /color:\s*var\(--color-primary-contrast\);/);
    assert.doesNotMatch(sel, /color:\s*white\s*;/);
});

test('literal white failed AA on the accent fill in every theme (non-vacuity)', () => {
    for (const theme of THEMES) {
        const fill = parseOklch(resolveToken(theme, '--accent'));
        const ratio = contrast(WHITE, fill);
        assert.ok(ratio < 4.5,
            `expected white to fail AA on ${theme} --accent, got ${ratio.toFixed(2)}:1`);
    }
});

test('on-accent ink clears AA on the accent fill in every theme', () => {
    for (const theme of THEMES) {
        const ink = parseOklch(resolveToken(theme, '--color-primary-contrast'));
        const fill = parseOklch(resolveToken(theme, '--accent'));
        const ratio = contrast(ink, fill);
        assert.ok(ratio >= 4.5,
            `--color-primary-contrast on ${theme} --accent failed AA: ${ratio.toFixed(2)}:1`);
    }
});

test('selected mention shape-cue bar keeps a dark fallback, not white', () => {
    const sel = accentSelectedRule();
    assert.match(sel, /box-shadow:\s*inset 3px 0 0 var\(--color-primary-contrast,\s*#000\);/,
        'the inset shape-cue bar must fall back to black, not white');
    assert.doesNotMatch(sel, /box-shadow:[^;]*#fff\b/i,
        'a white fallback bar must not return');
    // Non-text cue floor is 3:1 against the accent fill. The black bar
    // (the --color-primary-contrast luminance, 0) clears it via the same
    // >=4.5:1 ink ratio asserted above; a white bar failed it everywhere.
    for (const theme of THEMES) {
        const fill = parseOklch(resolveToken(theme, '--accent'));
        const whiteRatio = contrast(WHITE, fill);
        assert.ok(whiteRatio < 3,
            `${theme}: expected a white bar to fail the 3:1 non-text floor on --accent, got ${whiteRatio.toFixed(2)}:1`);
    }
});
