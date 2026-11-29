/**
 * WCAG 1.4.1 (Use of Color) regression for the voice-panel mode buttons.
 *
 * `src/js/voice/media.js` renders three voice-control buttons — Push-to-Talk,
 * Video and Share Screen — each with a fixed Phosphor glyph. Their on/off
 * state is mirrored to `aria-pressed` (assistive tech) and to the `.active`
 * class (sighted users). The base rule declares `border: none`, and the
 * `.active` rule changed only the `--error` background and the themed ink.
 * The glyph and geometry are byte-identical in either state, so a greyscale /
 * colour-blind sighted reader could not tell whether a mode was active.
 *
 * The fix adds an inset bottom bar (box-shadow) to the active state: a shape
 * cue that carries the state without hue. All original colour tokens and the
 * aria-pressed wiring are untouched. Scalar string/attribute assertions only
 * -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);
const mediaJs = readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped, line-anchored). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('active voice mode keeps its original colour tokens (no restyle)', () => {
    const active = blockFor('.voice-btn.active');
    assert.match(active, /background:\s*var\(--error\)\s*;/, 'the error fill must stay');
    assert.match(active, /color:\s*var\(--bg-primary\)\s*;/, 'the themed ink must stay');
});

test('base voice button has no border or shape cue to fall back on', () => {
    const base = blockFor('.voice-btn');
    assert.match(base, /border:\s*none\s*;/, 'base button has no border to recolour');
    assert.doesNotMatch(base, /\b(box-shadow|outline)\s*:/, 'idle button carries no shape cue');
});

test('active voice mode carries an inset bottom bar as a non-colour cue', () => {
    assert.match(
        blockFor('.voice-btn.active'),
        /box-shadow:\s*inset 0 -2px 0 currentColor\s*;/i,
        'the persistent on state must be marked by shape, not hue alone',
    );
});

test('the bar is exclusive to the persistent active state', () => {
    assert.doesNotMatch(blockFor('.voice-btn.danger'), /box-shadow/,
        'the disconnect button must not reuse the selection cue');
    assert.doesNotMatch(blockFor('.voice-btn:hover'), /box-shadow/,
        'hover must not reuse the selection cue');
});

test('JS keeps fixed glyphs and mirrors .active + aria-pressed', () => {
    for (const id of ['voice-ptt-btn', 'voice-video-btn', 'voice-screen-btn']) {
        assert.equal(mediaJs.includes(`id="${id}"`), true, `${id} still rendered`);
    }
    assert.equal(mediaJs.includes("pttBtn?.classList.toggle('active', !!this._pttMode);"), true);
    assert.equal(mediaJs.includes("videoBtn?.classList.toggle('active', this.isVideoEnabled);"), true);
    assert.equal(mediaJs.includes("screenBtn?.classList.toggle('active', this.isScreenSharing);"), true);
    assert.equal(mediaJs.includes("pttBtn?.setAttribute('aria-pressed', String(!!this._pttMode));"), true);
    // No icon swap for these mode buttons: the glyph stays identical in both states.
    assert.equal(mediaJs.includes("querySelector('i')"), false);
});
