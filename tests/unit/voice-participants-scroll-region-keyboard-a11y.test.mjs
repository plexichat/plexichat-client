// A11y: the voice panel's #voice-participants.voice-participants is the
// height-bounded overflow-y:auto scroll viewport for the participant strip
// (max-height:120px). Off-screen participants are reachable only by scrolling,
// so the container must be keyboard-focusable (tabindex="0") in addition to
// its existing list role and accessible name. Scalar/source assertions only;
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/voice/media.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/layout/user-panel.css', import.meta.url);

function voiceStripTag(source) {
    const m = source.match(/<div\b[^>]*\bid="voice-participants"[^>]*>/s);
    assert.ok(m, 'the #voice-participants scroll container must be rendered in media.js');
    return m[0];
}

test('voice participant strip is keyboard focusable (media.js)', async () => {
    const tag = voiceStripTag(await readFile(JS_PATH, 'utf8'));
    assert.match(tag, /tabindex="0"/, 'voice participant scroll container must be in the Tab order');
});

test('voice participant strip keeps its list role and accessible name', async () => {
    const tag = voiceStripTag(await readFile(JS_PATH, 'utf8'));
    assert.match(tag, /role="list"/, 'container must keep its list semantics');
    assert.match(tag, /aria-label="Voice participants"/, 'container must keep its accessible name');
});

test('voice participant strip remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(css, /\.voice-participants\s*\{[^}]*max-height:\s*120px/, 'must keep the 120px height cap');
    assert.match(css, /\.voice-participants\s*\{[^}]*overflow-y:\s*auto/, 'must keep the overflow-y:auto viewport');
});
