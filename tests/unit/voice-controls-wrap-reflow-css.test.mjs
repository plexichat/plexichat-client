/**
 * Narrow-width reflow guard for the voice control bar (WCAG 1.4.10).
 *
 * `_setupVoiceUI()` (src/js/voice/media.js) mounts five fixed 36px
 * `.voice-btn`s in one `.voice-controls` flex row: 5*36 + 4*--space-sm =
 * 212px. The collapsible channel sidebar can narrow to
 * --channel-sidebar-compact-width (60px) and clips with `overflow: hidden`,
 * leaving a 36px content box after the voice panel's 12px padding. The row
 * had no `flex-wrap`, so every button shrank below its 18px glyph, the icons
 * overlapped and the tail was clipped. The fix lets the row wrap and pins
 * each button to its size; the 240px sidebar still fits all five on one row.
 *
 * Reads the sources directly - scalar/attribute assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const PANEL_CSS = fs.readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
);
const BUTTONS_CSS = fs.readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);
const SIDEBAR_CSS = fs.readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const VARIABLES_CSS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const MEDIA_JS = fs.readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped, line-anchored). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    const match = re.exec(plain);
    assert.notEqual(match, null, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

/** Resolve a numeric px token, following var() aliases. */
function pxToken(name) {
    const plain = VARIABLES_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    let value = null;
    for (let hops = 0; hops < 4; hops += 1) {
        const found = hops === 0
            ? plain.match(new RegExp(`${name}:\\s*([^;]+);`))
            : plain.match(new RegExp(`${value}:\\s*([^;]+);`));
        assert.notEqual(found, null, `missing token: ${name}`);
        value = found[1].trim();
        const alias = value.match(/^var\(([^)]+)\)$/);
        if (!alias) break;
        value = alias[1];
    }
    const px = value.match(/^([\d.]+)px$/);
    assert.notEqual(px, null, `token ${name} is not a px length: ${value}`);
    return Number(px[1]);
}

test('voice control bar wraps instead of overflowing', () => {
    const controls = blockFor(PANEL_CSS, '.voice-controls');
    assert.match(controls, /display:\s*flex\b/, 'the bar stays a flex row');
    assert.match(controls, /flex-wrap:\s*wrap\b/, 'controls must wrap at narrow widths');
    assert.match(controls, /gap:\s*var\(--space-sm\)\s*;/, 'the token gap is unchanged');
    assert.match(controls, /justify-content:\s*center\b/, 'the bar stays centred');
});

test('wrapped controls keep their fixed 36px box', () => {
    const pinned = blockFor(PANEL_CSS, '.voice-controls .voice-btn');
    assert.match(pinned, /flex:\s*0 0 auto\s*;/, 'a wrapped line must not squeeze a button');
    const base = blockFor(BUTTONS_CSS, '.voice-btn');
    assert.match(base, /width:\s*36px\s*;/, 'the 36px control size is the pinned basis');
});

test('the controls cannot fit the compact sidebar without wrapping', () => {
    const buttonCount = (MEDIA_JS.match(/class="voice-btn/g) || []).length;
    assert.equal(buttonCount, 5, 'five controls are mounted in the bar');

    const gap = pxToken('--space-sm');
    const required = buttonCount * 36 + (buttonCount - 1) * gap;

    const panel = blockFor(PANEL_CSS, '.voice-panel');
    const padding = Number(panel.match(/padding:\s*([\d.]+)px\s*;/)[1]);
    const available = pxToken('--channel-sidebar-compact-width') - 2 * padding;

    assert.ok(
        required > available,
        `${required}px of controls fit the ${available}px compact content box; revisit the wrap guard`,
    );
    assert.match(
        blockFor(SIDEBAR_CSS, '.channel-sidebar.compact'),
        /overflow:\s*hidden\b/,
        'the compact sidebar clips whatever the row overflows',
    );
});
