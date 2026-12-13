/**
 * WCAG 1.4.11 (Non-text Contrast) regression for the settings switch thumb.
 *
 * `.toggle-slider::after` is the switch's on/off cue: an 18px white thumb on
 * the --bg-tertiary track, or on the checked --accent fill. White measures
 * ~1.23:1 on the light track and 1.80-2.48:1 on the accent fill in eight of
 * nine themes, so the thumb - and with it the switch position - disappeared.
 * The thumb now carries a 1px --color-primary-contrast ring: this test
 * computes, in every theme, that at least one of {white fill, ring} clears
 * 3:1 against each track colour. Stylesheets are read as text and every
 * assertion is scalar - no DOM and no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const inputsCss = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const MIN_RATIO = 3;
const WHITE_LUMINANCE = 1;

/** Parse `oklch(L% C hdeg)` (and unitless-L variants) into { L, C, h }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / (m[2] === '%' ? 100 : 1), C: Number(m[3]), h: Number(m[4]) };
}

/** The CSS text of one theme block (or the whole root palette when null). */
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
    const sections = [themeSection(theme), themeSection(null)];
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

const clamp = (x) => Math.min(1, Math.max(0, x));

/** WCAG relative luminance of a theme token. */
function tokenLuminance(theme, name) {
    const [r, g, b] = oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
    return 0.2126 * clamp(r) + 0.7152 * clamp(g) + 0.0722 * clamp(b);
}

function contrast(a, b) {
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Declaration block for the exact `.toggle-slider::after { ... }` rule. */
function thumbRule() {
    const marker = '.toggle-slider::after {';
    const at = inputsCss.indexOf(marker);
    assert.notEqual(at, -1, 'toggle-slider thumb rule not found');
    const open = at + marker.length - 1;
    let depth = 0;
    for (let i = open; i < inputsCss.length; i += 1) {
        if (inputsCss[i] === '{') depth += 1;
        else if (inputsCss[i] === '}') {
            depth -= 1;
            if (depth === 0) return inputsCss.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced .toggle-slider::after rule');
}

const thumb = thumbRule();
const shadowDeclaration = thumb.match(/box-shadow:\s*([^;]+);/);
assert.ok(shadowDeclaration, 'the thumb must declare a box-shadow');
const ring = shadowDeclaration[1].match(/0\s+0\s+0\s+1px\s+(var\(--[\w-]+\))/);
assert.ok(ring, 'the thumb box-shadow must carry a 1px theme-token ring');
const ringToken = ring[1];
const ringName = ringToken.slice('var('.length, -')'.length);

test('the thumb keeps its white fill and gains a token ring', () => {
    assert.match(thumb, /background:\s*white\s*;/, 'the base fill stays white');
    assert.match(
        shadowDeclaration[1],
        /var\(--color-primary-contrast\)/,
        'the ring uses the accent-contrast ink token',
    );
    assert.doesNotMatch(ring[0], /#|rgb\(|oklch\(|color-mix\(/i, 'the ring is a single token, not a literal');
});

test('the ring clears 3:1 against the checked accent fill in every theme', () => {
    for (const theme of THEMES) {
        const ratio = contrast(tokenLuminance(theme, ringName), tokenLuminance(theme, '--accent'));
        assert.ok(
            ratio >= MIN_RATIO,
            `${theme ?? 'root'} thumb ring on --accent is ${ratio.toFixed(2)}:1 (need >= 3:1)`,
        );
    }
});

test('the thumb keeps a visible edge on both track fills in every theme', () => {
    for (const theme of THEMES) {
        const ringLum = tokenLuminance(theme, ringName);
        for (const track of ['--bg-tertiary', '--accent']) {
            const trackLum = tokenLuminance(theme, track);
            const best = Math.max(contrast(WHITE_LUMINANCE, trackLum), contrast(ringLum, trackLum));
            assert.ok(
                best >= MIN_RATIO,
                `${theme ?? 'root'} thumb on ${track}: best edge is ${best.toFixed(2)}:1 (need >= 3:1)`,
            );
        }
    }
});

test('the ring token is not a track colour (non-vacuity)', () => {
    assert.notEqual(ringToken, 'var(--accent)');
    assert.notEqual(ringToken, 'var(--bg-tertiary)');
});
