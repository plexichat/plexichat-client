/**
 * Voice recorder status row - it must take its own full-width line in the
 * composer.
 *
 * `showVoiceRecorder()` (src/js/features/voice/index.js) appends
 * `.voice-recorder-panel` to `#message-input-container`, which
 * components/inputs.css lays out as a non-wrapping flex row holding
 * `#message-form`. With no flex basis the panel became a second flex item
 * beside the form and took its max-content width out of the composer: at
 * 320px the field collapsed to a few dozen pixels while recording. voice.css
 * now gives the panel a 100% basis and lets the container wrap only while the
 * recorder is mounted, so the bar sits on its own line under the composer
 * (the panel's border-top is the separator). Geometry only.
 *
 * Scalar/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const VOICE_CSS = fs.readFileSync(
    new URL('../../src/css/features/voice.css', import.meta.url), 'utf8',
);
const INPUTS_CSS = fs.readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/features/voice/index.js', import.meta.url), 'utf8',
);

/** Declaration block for an exact selector prelude (comments stripped). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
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
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

test('composer container is the non-wrapping flex row the panel is mounted in', () => {
    const container = blockFor(INPUTS_CSS, '.message-input-container');
    assert.match(container, /display:\s*flex\s*;/, 'composer container stays a flex row');
    assert.match(container, /align-items:\s*flex-end\s*;/, 'items stay bottom-aligned');
    assert.doesNotMatch(container, /flex-wrap:\s*wrap\b/, 'the base container does not wrap');

    const form = blockFor(INPUTS_CSS, '.message-input-container #message-form');
    assert.match(form, /flex:\s*1\s*;/, 'the form is the flexible composer item');
    assert.match(form, /min-width:\s*0\s*;/, 'the form may shrink below min-content');
});

test('recorder panel claims a full-width line instead of sharing the form row', () => {
    const panel = blockFor(VOICE_CSS, '.voice-recorder-panel');
    assert.match(panel, /flex:\s*1 1 100%\s*;/, 'panel basis spans the container line');

    // Class-keyed instead of :has(.voice-recorder-panel): the composer is
    // restyled on every keystroke, and showVoiceRecorder() toggles the
    // `voice-recorder-open` class on the container as the panel shows/hides.
    const wrapping = blockFor(VOICE_CSS, '.message-input-container.voice-recorder-open');
    assert.match(wrapping, /flex-wrap:\s*wrap\s*;/, 'container wraps only while the recorder is open');
    assert.doesNotMatch(VOICE_CSS, /\.message-input-container:has\(/, 'no descendant :has() scan on the composer');
});

test('live JS mounts the panel as a direct child of the composer container', () => {
    assert.match(
        JS,
        /document\.getElementById\(['"]message-input-container['"]\)\?\.appendChild\(recorder\)/,
        'the recorder panel is appended to #message-input-container',
    );
    assert.match(JS, /recorder\.className\s*=\s*['"]voice-recorder-panel['"]/,
        'the mounted node carries the styled class');
    assert.match(JS, /getElementById\(['"]message-input-container['"]\)\?\.classList\.add\(['"]voice-recorder-open['"]\)/,
        'showing the panel marks the container');
    assert.match(JS, /getElementById\(['"]message-input-container['"]\)\?\.classList\.remove\(['"]voice-recorder-open['"]\)/,
        'hiding the panel unmarks the container');
});
