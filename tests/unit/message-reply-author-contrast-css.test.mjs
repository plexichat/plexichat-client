/**
 * Reply-author ink contrast in the light theme.
 *
 * `.reply-author` is the bold display name inside the parent-message link
 * (`.message-reply-ref`, rendered at the top of a message row) and inside the
 * composer's reply indicator. It painted `var(--accent)` directly. In the dark
 * themes that is fine (the accent is light on a dark surface), but the light
 * theme keeps the same light accent while `--bg-secondary` flips to white:
 * oklch(78% 0.17 165) on oklch(100% 0 0) is ~1.7:1, far below WCAG AA 4.5:1,
 * so the replied-to author name was nearly invisible. The light theme already
 * defines `--accent-ink` as the accent deepened for ink use; consuming that
 * token leaves every dark theme unchanged (where it aliases `--accent`).
 *
 * Scalar CSS-token + numeric contrast assertions only - no DOM, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const messagesCss = read('../../src/css/features/messages.css');
const variablesCss = read('../../src/css/base/variables.css');
const rendererJs = read('../../src/js/modules/messages/message-renderer.js');

/** Declaration block for an exact selector (comments stripped, line-anchored). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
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

/** The CSS text for one theme block (or the root palette when theme is null). */
function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

/** Read a token from a theme block, falling back to :root. */
function readToken(theme, name) {
    for (const section of [themeSection(theme), themeSection(null)]) {
        const match = section.match(new RegExp(`${name}:\\s*([^;]+);`));
        if (match) return match[1].trim();
    }
    assert.fail(`missing token in ${theme ?? 'root'}: ${name}`);
}

/** Resolve a plain oklch() token, following var() aliases. */
function resolveOklch(theme, name) {
    let value = readToken(theme, name);
    for (let hops = 0; hops < 4 && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = readToken(theme, inner[1]);
    }
    return parseOklch(value);
}

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    return [
        Math.max(0, Math.min(1, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
        Math.max(0, Math.min(1, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
        Math.max(0, Math.min(1, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)),
    ];
}

function luminance(color) {
    const [r, g, b] = oklchToLinearRgb(color);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** `color-mix(in oklch, <color>, black <amount>)` interpolates L and C. */
function mixWithBlack(color, amount) {
    return { L: color.L * (1 - amount), C: color.C * (1 - amount), h: color.h };
}

test('reply author consumes the link-ink token, not the raw accent', () => {
    const author = blockFor(messagesCss, '.reply-author');
    assert.match(author, /color:\s*var\(--accent-ink\)\s*;/, '.reply-author must use --accent-ink');
    assert.doesNotMatch(author, /color:\s*var\(--accent\)\s*;/, 'raw --accent fails AA in the light theme');
});

test('renderer actually emits .reply-author inside the message reply link (non-vacuity)', () => {
    assert.match(
        rendererJs,
        /class="message-reply-ref"[\s\S]*?<span class="reply-author">/,
        'message-reply-ref markup must carry .reply-author for this rule to matter',
    );
});

test('dark themes keep the accent appearance through the :root alias', () => {
    assert.match(readToken(null, '--accent-ink'), /^var\(--accent\)$/, ':root --accent-ink must alias --accent');
});

test('light theme deepens --accent-ink instead of using the light accent as ink', () => {
    const light = themeSection('light');
    const match = light.match(/--accent-ink:\s*color-mix\(in oklch,\s*var\(--accent\),\s*black ([\d.]+)%\)\s*;/);
    assert.ok(match, 'light theme must darken --accent-ink with an OKLCH black mix');
    assert.doesNotMatch(light, /--accent-ink:\s*var\(--accent\)\s*;/, 'raw accent is unreadable on the light surface');
});

test('raw accent fails AA on the light message surface while the deepened ink clears it', () => {
    const surface = resolveOklch('light', '--bg-secondary');
    const accent = resolveOklch(null, '--accent');
    const light = themeSection('light');
    const amount = Number(light.match(/--accent-ink:\s*color-mix\(in oklch,\s*var\(--accent\),\s*black ([\d.]+)%\)/)[1]) / 100;

    const before = contrast(accent, surface);
    const after = contrast(mixWithBlack(accent, amount), surface);
    assert.ok(before < 4.5, `raw accent on the light surface was ${before.toFixed(2)}:1 (expected < 4.5)`);
    assert.ok(after >= 4.5, `deepened accent ink on the light surface was ${after.toFixed(2)}:1 (expected >= 4.5)`);
});
