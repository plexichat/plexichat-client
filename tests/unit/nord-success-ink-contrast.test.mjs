/**
 * Nord success-ink contrast regression.
 *
 * Nord never overrode --success/--good, so its status ink inherited the
 * root 74% lightness tuned for near-black surfaces. Computed from the live
 * tokens in variables.css (OKLCH -> linear sRGB -> WCAG luminance), that
 * ink lands at 4.65:1 on --bg-elevated and 4.27:1 on --bg-hover in Nord --
 * below AA's 4.5:1 for normal-size text once a status row (`.status-enabled`
 * / `.status-active` in badges.css, e.g. bot-list rows that hover to
 * --bg-hover) is hovered. The parallel Nord danger/error tokens were
 * already raised for exactly this reason; success/good were missed.
 * Raising only the lightness to 78% (same hue/chroma) clears AA on every
 * Nord surface, and the theme-aware page ink (--bg-primary) on the success
 * fill (.btn-accept) only gains contrast.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const badgesCss = readFileSync(new URL('../../src/css/components/badges.css', import.meta.url), 'utf8');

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

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

function resolveToken(theme, name) {
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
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
function luminance(lin) {
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function contrast(a, b) {
    return contrastLin(oklchToLinearRgb(a), oklchToLinearRgb(b));
}

const NORD_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];
// The previously inherited root value, kept here only to prove it failed.
const OLD_SUCCESS = { L: 0.74, C: 0.19, h: 145 };

test('status badges are text labels painted with the --success token', () => {
    for (const sel of ['.status-enabled', '.status-active']) {
        const block = blockFor(badgesCss, sel);
        assert.match(block, /color:\s*var\(--success\)\s*;/, `${sel} ink comes from --success`);
    }
});

test('nord overrides --success and --good at 78% lightness, same hue/chroma as root', () => {
    const nord = themeSection('nord');
    assert.match(nord, /--success:\s*oklch\(78% 0\.19 145deg\)\s*;/);
    assert.match(nord, /--good:\s*oklch\(78% 0\.19 145deg\)\s*;/);
    const root = parseOklch(resolveToken(null, '--success'));
    const nordInk = parseOklch(resolveToken('nord', '--success'));
    assert.equal(nordInk.C, root.C, 'chroma unchanged');
    assert.equal(nordInk.h, root.h, 'hue unchanged');
    assert.ok(nordInk.L > root.L, 'only lightness raised');
});

test('the inherited 74% success ink failed AA on the lightest nord surface', () => {
    const hoverBefore = contrast(OLD_SUCCESS, parseOklch(resolveToken('nord', '--bg-hover')));
    assert.ok(hoverBefore < 4.5, `--bg-hover: inherited ink was ${hoverBefore.toFixed(2)}:1 (expected < 4.5)`);
});

test('nord --success/--good clear AA on every nord surface', () => {
    for (const token of ['--success', '--good']) {
        const ink = parseOklch(resolveToken('nord', token));
        for (const name of NORD_SURFACES) {
            const surface = parseOklch(resolveToken('nord', name));
            const ratio = contrast(ink, surface);
            assert.ok(ratio >= 4.5, `${token} on ${name} was ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
});

test('the theme-aware page ink still clears AA on the nord success fill', () => {
    const fill = parseOklch(resolveToken('nord', '--success'));
    const pageInk = parseOklch(resolveToken('nord', '--bg-primary'));
    const ratio = contrast(pageInk, fill);
    assert.ok(ratio >= 4.5, `--bg-primary ink on nord --success fill was ${ratio.toFixed(2)}:1 (expected >= 4.5)`);
});
