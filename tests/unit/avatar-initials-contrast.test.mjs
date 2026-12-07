/**
 * Avatar-initials contrast regression (accent fill).
 *
 * `.avatar-initials` is the fallback label painted inside the accent-filled
 * avatars (.user-avatar, .message-avatar, .friend-avatar, .profile-avatar)
 * when there is no image. It used to use literal `white`. On the design-system
 * --accent fill (oklch(78% 0.17 165deg)) white lands at ~1.86:1 — below WCAG
 * AA's 4.5:1 for small text and even below the 3:1 non-text floor. The design
 * system's label-on-accent token (--color-primary-contrast, black) clears AA
 * at ~11.27:1 and is already what the unread-count badge uses for the same
 * job on the same fill.
 *
 * Ratios are computed from the token values in variables.css, not hard-coded,
 * so a future token drift that breaks AA fails this test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const avatarsCss = readFileSync(new URL('../../src/css/components/avatars.css', import.meta.url), 'utf8');
const profileCss = readFileSync(new URL('../../src/css/features/profile.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Parse an `oklch(L% C hdeg)` string into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** Read a token's raw declaration value from variables.css. */
function token(name) {
    const m = variablesCss.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `missing token: ${name}`);
    return m[1].trim();
}

/** Every themed override of --accent, so the fix is checked in all themes. */
function accentFills() {
    const fills = [...variablesCss.matchAll(/--accent:\s*([^;]+);/g)].map((m) => parseOklch(m[1].trim()));
    assert.ok(fills.length > 0, 'no --accent tokens found');
    return fills;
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

/** Declaration block for an exact selector (comments stripped). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

const white = { L: 1, C: 0, h: 0 }; // #fff / the `white` keyword
const labelInk = parseOklch(token('--color-primary-contrast'));

test('white initials failed AA on the accent fill, so no rule uses literal white', () => {
    for (const fill of accentFills()) {
        const before = contrast(white, fill);
        assert.ok(before < 4.5, `expected old white initials to fail AA, got ${before.toFixed(2)}:1`);
    }
    assert.doesNotMatch(blockFor(avatarsCss, '.avatar-initials'), /color:\s*white\s*;/);
    assert.doesNotMatch(blockFor(profileCss, '.profile-avatar .avatar-initials'), /color:\s*white\s*;/);
});

test('avatar initials use the design-system label-on-accent ink', () => {
    assert.match(blockFor(avatarsCss, '.avatar-initials'), /color:\s*var\(--color-primary-contrast\)\s*;/);
    assert.match(blockFor(profileCss, '.profile-avatar .avatar-initials'), /color:\s*var\(--color-primary-contrast\)\s*;/);
});

test('the accent fill on avatars stays unchanged', () => {
    assert.match(blockFor(avatarsCss, '.user-avatar'), /background:\s*var\(--accent\)\s*;/);
    assert.match(blockFor(avatarsCss, '.friend-avatar'), /background:\s*var\(--accent\)\s*;/);
});

test('label-on-accent ink clears AA on every themed accent fill', () => {
    for (const fill of accentFills()) {
        const after = contrast(labelInk, fill);
        assert.ok(after >= 4.5, `initials contrast must meet AA on every accent, got ${after.toFixed(2)}:1`);
    }
});
