/**
 * Last-read divider rule contrast regression (light theme).
 *
 * The unread "new messages" divider (".last-read-divider", rendered by
 * message-renderer.js / message-ui.js / message-virtual-list.js) is a flex row
 * whose only visual separation is the two 1px ::before / ::after rules. They
 * were painted with the raw --accent *fill* token at half opacity. --accent is
 * tuned as a fill for dark surfaces: on the light theme's white message pane
 * (--bg-secondary) the composite lands at ~1.4:1, so the divider effectively
 * disappears in that one theme.
 *
 * --accent-ink is the declared "accent used as ink" counterpart (dark themes
 * alias it to --accent, the light theme deepens it). The rules now use it, and
 * the label already did. 3:1 is WCAG 1.4.11's floor for non-text graphical
 * objects; ratios below are computed from the live token declarations and the
 * rule's own opacity, not hard-coded.
 *
 * Scalar CSS-token + numeric contrast assertions only -- no DOM, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const messagesCss = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const BEFORE = '.last-read-divider::before';
const AFTER = '.last-read-divider::after';
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        assert.fail(`unbalanced CSS block for: ${selector}`);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

/** CSS text for one theme block (or the root palette when theme is null). */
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
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
    const read = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`(?:^|[\\s;{])${n}:\\s*([^;]+);`));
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

/** Parse an `oklch(L% C hdeg)` value. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** The accent-text token: plain OKLCH alias, or the light-theme color-mix. */
function accentInk(theme) {
    const raw = resolveToken(theme, '--accent-ink');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected accent-ink mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const accent = parseOklch(resolveToken(theme, '--accent'));
    return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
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

/** Linear sRGB -> gamma-encoded sRGB, clamped to the displayable gamut. */
function toSrgb(linear) {
    return linear.map((v) => {
        const clamped = Math.min(1, Math.max(0, v));
        return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
    });
}

/** Composite `ink` at `alpha` over `surface` (both gamma-encoded sRGB). */
function compositeOver(ink, surface, alpha) {
    return ink.map((c, i) => c * alpha + surface[i] * (1 - alpha));
}

function luminance(srgb) {
    const [r, g, b] = srgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function opacityOf(block) {
    const m = block.match(/opacity:\s*([\d.]+)\s*;/);
    assert.ok(m, 'the rule declares an opacity');
    return Number(m[1]);
}

const beforeBlock = blockFor(messagesCss, BEFORE);
const afterBlock = blockFor(messagesCss, AFTER);

test('both divider rules use the theme-aware accent ink, symmetrically', () => {
    for (const block of [beforeBlock, afterBlock]) {
        assert.match(block, /background:\s*var\(--accent-ink\)\s*;/, 'rules must use the accent-text token');
        assert.doesNotMatch(block, /background:\s*var\(--accent\)\s*;/, 'raw --accent is a fill colour, not ink');
        assert.match(block, /height:\s*1px\s*;/, 'the hairline thickness is unchanged');
    }
    assert.equal(opacityOf(beforeBlock), opacityOf(afterBlock), 'the two rules stay visually symmetric');
});

test('the old raw fill at half opacity was invisible on the light pane', () => {
    const raw = parseOklch(resolveToken('light', '--accent'));
    const bg = toSrgb(oklchToLinearRgb(parseOklch(resolveToken('light', '--bg-secondary'))));
    const line = compositeOver(toSrgb(oklchToLinearRgb(raw)), bg, 0.5);
    const before = contrast(line, bg);
    assert.ok(before < 2, `light: old rule was ${before.toFixed(2)}:1 (expected < 2, effectively invisible)`);
});

test('the ink rule clears the 3:1 non-text floor in every theme', () => {
    const alpha = opacityOf(beforeBlock);
    for (const theme of THEMES) {
        const bg = toSrgb(oklchToLinearRgb(parseOklch(resolveToken(theme, '--bg-secondary'))));
        const ink = toSrgb(oklchToLinearRgb(accentInk(theme)));
        const after = contrast(compositeOver(ink, bg, alpha), bg);
        assert.ok(after >= 3,
            `${theme ?? 'root'} on --bg-secondary: divider rule was ${after.toFixed(2)}:1 (expected >= 3)`);
    }
});
