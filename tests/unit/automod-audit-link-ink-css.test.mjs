/**
 * Contrast guard for the inline AutoMod "View audit log" link.
 *
 * `.automod-audit-link` is inline running text in the tombstone sentence
 * (rendered by message-renderer.js as a link-styled button). It used the raw
 * fill tokens `var(--accent)` / `var(--accent-hover)`. In the light theme
 * `--accent` (oklch 78% 0.17 165deg) sits at ~2.1-2.3:1 on the near-white
 * message surfaces (--bg-primary 97% / --bg-secondary 100%) and
 * `--accent-hover` is even lighter (~1.8-1.9:1) -- both below WCAG AA 4.5:1,
 * so the only non-colour cue (the persistent underline) was attached to text
 * that was itself unreadable at AA. It must use the same link-ink system as
 * the global `a` rule in base/typography.css: `--accent-ink` at rest and
 * `--accent-ink-hover` on hover. In dark themes those tokens alias
 * `--accent` / `--accent-hover` exactly (variables.css :root), so the dark
 * appearance is unchanged; only the light theme, where the ink tokens are
 * deepened with color-mix to clear AA, changes.
 *
 * Scalar CSS-token + numeric OKLCH contrast assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const variables = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const renderer = readFileSync(
    new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped, brace-matched). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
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

function parseOklch(value, label) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value for ${label}: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

function tokenIn(section, name) {
    const m = section.match(new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*([^;]+);`));
    assert.ok(m, `missing token ${name}`);
    return m[1].trim();
}

function themeSection(theme) {
    if (theme === null) return variables.slice(0, variables.indexOf('\n[data-theme='));
    const start = variables.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variables.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const s_ = L - 0.0638541728 * a - 1.4277935461 * b;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
}

function contrast(fg, bg) {
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const lf = lum(oklchToLinearRgb(fg));
    const lb = lum(oklchToLinearRgb(bg));
    return (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
}

const root = themeSection(null);
const light = themeSection('light');
const accent = parseOklch(tokenIn(root, '--accent'), '--accent');
const accentHover = parseOklch(tokenIn(root, '--accent-hover'), '--accent-hover');
const lightSurfaces = ['--bg-primary', '--bg-secondary'].map((n) => parseOklch(tokenIn(light, n), n));
// Light-theme ink tokens: color-mix(in oklch, var(--accent), black 45%|55%).
// Mixing toward oklch(0% 0 0deg) scales L and C by the accent share.
const ink = { L: accent.L * 0.55, C: accent.C * 0.55, h: accent.h };
const inkHover = { L: accent.L * 0.45, C: accent.C * 0.45, h: accent.h };

test('automod audit link really renders inline in the tombstone text (non-vacuity)', () => {
    assert.match(renderer, /class="automod-audit-link"/, 'renderer emits the audit link element');
    assert.match(renderer, />View audit log<\/button>/, 'visible label is "View audit log"');
});

test('audit link uses link-ink tokens, not the raw fill accent, and keeps its underline', () => {
    const base = blockFor('.automod-audit-link');
    assert.match(base, /color:\s*var\(--accent-ink\)\s*;/, 'resting ink must be the AA link-ink token');
    assert.doesNotMatch(base, /color:\s*var\(--accent\)\s*;/, 'raw --accent (fill) fails AA in the light theme');
    assert.match(base, /text-decoration:\s*underline\s*;/, 'persistent non-colour cue at rest');
    const hover = blockFor('.automod-audit-link:hover');
    assert.match(hover, /color:\s*var\(--accent-ink-hover\)\s*;/, 'hover must shift to the link-ink-hover token');
    assert.doesNotMatch(hover, /color:\s*var\(--accent-hover\)\s*;/, 'raw --accent-hover is the fill hover, not link ink');
    assert.doesNotMatch(hover, /text-decoration:\s*none\s*;/, 'hover must not strip the underline');
});

test('ink tokens are the deepened light-theme values and exact dark aliases', () => {
    assert.match(light, /--accent-ink:\s*color-mix\(in oklch, var\(--accent\), black 45%\)\s*;/,
        'light --accent-ink deepens the accent toward black by 45%');
    assert.match(light, /--accent-ink-hover:\s*color-mix\(in oklch, var\(--accent\), black 55%\)\s*;/,
        'light --accent-ink-hover deepens the accent toward black by 55%');
    assert.match(root, /--accent-ink:\s*var\(--accent\)\s*;/, 'dark/default ink aliases the accent exactly');
    assert.match(root, /--accent-ink-hover:\s*var\(--accent-hover\)\s*;/, 'dark/default ink-hover aliases accent-hover exactly');
});

test('old raw accent ink failed AA on light message surfaces; link ink clears it', () => {
    for (const surface of lightSurfaces) {
        const before = contrast(accent, surface);
        assert.ok(before < 4.5, `raw --accent on light surface was ${before.toFixed(2)}:1 (expected < AA)`);
        const beforeHover = contrast(accentHover, surface);
        assert.ok(beforeHover < 4.5, `raw --accent-hover on light surface was ${beforeHover.toFixed(2)}:1 (expected < AA)`);
        const after = contrast(ink, surface);
        assert.ok(after >= 4.5, `link ink on light surface is ${after.toFixed(2)}:1 (expected >= AA)`);
        const afterHover = contrast(inkHover, surface);
        assert.ok(afterHover >= 4.5, `link ink-hover on light surface is ${afterHover.toFixed(2)}:1 (expected >= AA)`);
    }
});

test('dark/default appearance is unchanged: aliased accent already clears AA there', () => {
    const darkSurface = parseOklch(tokenIn(root, '--bg-secondary'), 'root --bg-secondary');
    const ratio = contrast(accent, darkSurface);
    assert.ok(ratio >= 4.5, `raw accent on the dark/default surface is ${ratio.toFixed(2)}:1 (expected >= AA)`);
});
