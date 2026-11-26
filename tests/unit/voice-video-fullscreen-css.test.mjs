/**
 * Native fullscreen video - scalar CSS-text assertions only.
 *
 * toggleVideoFullscreen() (src/js/voice/ui.js) calls the native Fullscreen API
 * (container.requestFullscreen()); it never adds a `.fullscreen` class.
 * user-panel.css styled `.voice-video-container.fullscreen` and its nested
 * `.voice-video`, so those rules never matched and fullscreen video kept the
 * anchored 180x135 tile layout instead of the intended centred, viewport-sized
 * surface. Adding the `:fullscreen` pseudo-class to the same selectors makes
 * the already-written rules apply in real fullscreen. Declarations are shared
 * verbatim: no new colours or new values. No DOM / deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(new URL('../../src/css/layout/user-panel.css', import.meta.url), 'utf8');
const JS = readFileSync(new URL('../../src/js/voice/ui.js', import.meta.url), 'utf8');

/** Declaration body of a rule whose prelude contains `selector` as a member. */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2].trim();
    }
    assert.fail(`expected a rule for \`${selector}\``);
}

test('fullscreen is entered through the native Fullscreen API (non-vacuity)', () => {
    assert.match(JS, /container\.requestFullscreen\(\)/,
        'toggleVideoFullscreen must use requestFullscreen()');
    assert.doesNotMatch(JS, /classList\.add\(['"]fullscreen['"]\)/,
        'no .fullscreen class is added to the container');
});

test('native :fullscreen state is styled by the container rule', () => {
    const block = blockFor(CSS, '.voice-video-container:fullscreen');
    assert.match(block, /inset:\s*0\s*;/);
    assert.match(block, /max-width:\s*none\s*;/);
    assert.match(block, /justify-content:\s*center\s*;/);
    assert.match(block, /align-items:\s*center\s*;/);
});

test('videos expand within native :fullscreen', () => {
    const block = blockFor(CSS, '.voice-video-container:fullscreen .voice-video');
    assert.match(block, /width:\s*auto\s*;/);
    assert.match(block, /height:\s*auto\s*;/);
    assert.match(block, /max-width:\s*90vw\s*;/);
    assert.match(block, /max-height:\s*90vh\s*;/);
});

test('native and legacy selectors share identical declarations', () => {
    assert.equal(blockFor(CSS, '.voice-video-container:fullscreen'),
        blockFor(CSS, '.voice-video-container.fullscreen'),
        'no new declarations were introduced for the pseudo-class');
    assert.equal(blockFor(CSS, '.voice-video-container:fullscreen .voice-video'),
        blockFor(CSS, '.voice-video-container.fullscreen .voice-video'),
        'the nested rule is reused verbatim');
});
