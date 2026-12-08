/**
 * Loader-palette contrast on the light theme.
 *
 * The PCX loader tokens (`--pcx-loader-teal` / `-purple` / `-core`) were
 * declared once in animations.css with neon values tuned for dark surfaces:
 * #00ffc6 and #e9d5ff sit at ~1.1-1.4:1 against the light theme's white /
 * near-white surfaces, far below the WCAG 1.4.11 3:1 floor for non-text
 * indicators, so the spinner ring and core dot were effectively invisible.
 * animations.css now deepens the same hues under [data-theme="light"].
 *
 * Scalar CSS-text + numeric WCAG assertions only -- no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const animationsCss = readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url),
    'utf8',
);
const variablesCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

const LOADER_TOKENS = ['--pcx-loader-teal', '--pcx-loader-purple', '--pcx-loader-core'];

/** Declaration block of the first exact `selector { ... }` rule (comments stripped). */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block: ${selector}`);
}

function tokenIn(block, name) {
    const match = block.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(match, `missing token ${name}`);
    return match[1].trim();
}

/** WCAG relative luminance of a `#rrggbb` colour. */
function hexLuminance(hex) {
    const value = hex.replace('#', '');
    assert.match(value, /^[0-9a-f]{6}$/i, `expected a 6-digit hex colour, got ${hex}`);
    const [r, g, b] = [0, 2, 4].map((i) => {
        const c = parseInt(value.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG relative luminance of an `oklch(L% C hdeg)` colour (Ottosson's matrices). */
function oklchLuminance(value) {
    const match = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(match, `unsupported OKLCH value: ${value}`);
    const [L, C, hDeg] = [Number(match[1]) / 100, Number(match[2]), Number(match[3])];
    const hr = (hDeg * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const [l, m, s] = [l_ ** 3, m_ ** 3, s_ ** 3];
    const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(l1, l2) {
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('the dark loader palette stays the original brand values', () => {
    const root = blockFor(animationsCss, ':root');
    assert.equal(tokenIn(root, '--pcx-loader-teal'), '#00ffc6');
    assert.equal(tokenIn(root, '--pcx-loader-purple'), '#8b5cf6');
    assert.equal(tokenIn(root, '--pcx-loader-core'), '#e9d5ff');
});

test('every loader token is overridden for the light theme', () => {
    const light = blockFor(animationsCss, '[data-theme="light"]');
    for (const token of LOADER_TOKENS) {
        const value = tokenIn(light, token);
        assert.match(value, /^#[0-9a-f]{6}$/i, `${token} must be a hex colour, got ${value}`);
    }
});

test('the light loader palette clears the 3:1 non-text contrast floor', () => {
    const light = blockFor(animationsCss, '[data-theme="light"]');
    const lightTheme = blockFor(variablesCss, '[data-theme="light"]');
    const surfaces = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-hover'];
    for (const surface of surfaces) {
        const surfaceLum = oklchLuminance(tokenIn(lightTheme, surface));
        for (const token of LOADER_TOKENS) {
            const ratio = contrast(hexLuminance(tokenIn(light, token)), surfaceLum);
            assert.ok(
                ratio >= 3,
                `${token} is ${ratio.toFixed(2)}:1 on light ${surface} -- below the 3:1 floor`,
            );
        }
    }
});
