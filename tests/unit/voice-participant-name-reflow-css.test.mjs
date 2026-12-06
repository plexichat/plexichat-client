/**
 * Narrow-width reflow guard for voice participant names (WCAG 1.4.10).
 *
 * `.voice-participant` is a flex row (avatar, name, quality dot, volume bar)
 * and `.voice-participant-name` is its `flex: 1` child. media.js writes the
 * server-supplied username into that span as text. With the default
 * `min-width: auto` a single unbroken username kept its min-content width, so
 * the row widened past the voice panel and the tail was clipped instead of
 * ellipsizing at 320px / 200% zoom. `min-width: 0` lets the existing
 * single-line ellipsis engage; short names and the wrapping layout are
 * unchanged.
 *
 * Reads the sources directly - scalar/attribute assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('voice participant row keeps its wrapping flex layout', () => {
    const row = blockFor('.voice-participant');
    assert.match(row, /display:\s*flex\b/, 'identity row stays a flex row');
    assert.match(row, /flex-wrap:\s*wrap\b/, 'the volume bar still wraps to its own line');
    assert.match(row, /align-items:\s*center\b/, 'vertical centring is unchanged');
});

test('long usernames shrink so the name ellipsizes inside the row', () => {
    const name = blockFor('.voice-participant-name');
    assert.match(name, /flex:\s*1\b/, 'flex growth is unchanged');
    assert.match(name, /min-width:\s*0\b/, 'flex child must shrink below its min-content width');
    assert.match(name, /white-space:\s*nowrap\b/, 'the name stays on one line');
    assert.match(name, /overflow:\s*hidden\b/, 'the overflowing tail is clipped');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'the clipped tail ends in an ellipsis');
    assert.match(name, /font-size:\s*0\.8125rem\b/, 'font size is unchanged');
    assert.match(name, /color:\s*var\(--text-primary\)\s*;/, 'ink is unchanged');
});

test('live markup paints a server-supplied username into the name', () => {
    assert.match(JS, /class="voice-participant-name"/, 'the name span is mounted in live JS');
    assert.match(
        JS,
        /\.voice-participant-name'\)\.textContent\s*=\s*AppState\.currentUser\?\.username/,
        'a server-controlled username is written into it',
    );
});
