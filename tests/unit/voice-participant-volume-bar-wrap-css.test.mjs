/**
 * Voice participant tile layout: the per-participant volume bar must be able
 * to wrap onto its own line.
 *
 * `src/js/voice/media.js` builds each `.voice-participant` row as a flex row:
 * avatar, name (flex:1, overflow:hidden, ellipsis), optional PTT/mute hints,
 * quality dot, and `.voice-volume-bar`. The bar is `flex: 0 0 100%` — a
 * full-width line — but the row had no `flex-wrap`, so a nowrap flex container
 * could never place the bar on that line. The row over-constrained: the name
 * collapsed toward zero, the identity controls bunched up, and the bar spilled
 * past the panel edge. Adding `flex-wrap: wrap` lets the 100%-basis bar drop
 * beneath the identity row; the existing token-backed `gap` keeps the spacing.
 *
 * Read the stylesheet and JS source directly — scalar/attribute assertions
 * only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const USER_PANEL_CSS = fileURLToPath(new URL('../../src/css/layout/user-panel.css', import.meta.url));
const VOICE_MEDIA_JS = fileURLToPath(new URL('../../src/js/voice/media.js', import.meta.url));
const css = fs.readFileSync(USER_PANEL_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('participant row keeps its flex identity-row layout', () => {
    const row = blockFor('.voice-participant');
    assert.match(row, /display:\s*flex\b/, 'participant row must stay a flex container');
    assert.match(row, /align-items:\s*center\b/, 'avatar and controls stay vertically centred');
    assert.match(row, /gap:\s*var\(--space-sm\)/, 'row keeps its token-backed gap');
});

test('full-width volume bar can wrap onto its own line', () => {
    const bar = blockFor('.voice-volume-bar');
    assert.match(bar, /flex:\s*0\s+0\s+100%\s*;/, 'bar keeps its full-width basis');

    const row = blockFor('.voice-participant');
    assert.match(
        row,
        /flex-wrap:\s*wrap\b/,
        'the participant row must wrap so the 100%-basis bar can drop beneath the identity row',
    );
});

test('live markup mounts the volume bar inside a participant row', () => {
    const js = fs.readFileSync(VOICE_MEDIA_JS, 'utf8');
    assert.match(js, /className\s*=\s*'voice-participant'/, 'participant row is emitted in live JS');
    assert.match(js, /class="voice-volume-bar"/, 'volume bar is a child of the participant row');
});
