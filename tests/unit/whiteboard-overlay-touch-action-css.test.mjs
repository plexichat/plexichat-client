/**
 * Touch-action scoping guard for the PlexiBoard stage layers.
 *
 * The stage used to give both the drawing canvas and the decorative remote
 * cursor overlay a blanket `touch-action: none`. The overlay is a full-size
 * pointer-transparent layer (pointer-events:none): declaring a gesture block
 * on it is unnecessary and, if it is ever made a hit target, suppresses valid
 * tap/pan gestures. Scope the gesture block to the drawing surface (the real
 * drag handle) and keep the minimap drag handle; leave the overlay neutral.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/whiteboard.css', import.meta.url),
    'utf8',
);

function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const want = selector.replace(/\s+/g, ' ');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        const sel = match[1].trim().replace(/\s+/g, ' ');
        if (sel === want) return match[2];
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('stage layer geometry stays shared and full-bleed', () => {
    const layers = blockFor('.whiteboard-canvas,\n.whiteboard-overlay');
    assert.match(layers, /position:\s*absolute\s*;/, 'layers stay absolute');
    assert.match(layers, /inset:\s*0\s*;/, 'layers stay full-bleed');
    assert.match(layers, /width:\s*100%\s*;/, 'width unchanged');
    assert.match(layers, /height:\s*100%\s*;/, 'height unchanged');
});

test('blanket touch-action none is scoped to the drawing surface only', () => {
    const layers = blockFor('.whiteboard-canvas,\n.whiteboard-overlay');
    assert.doesNotMatch(layers, /touch-action/, 'shared geometry rule must not blanket-block gestures');

    const canvas = blockFor('.whiteboard-canvas');
    assert.match(canvas, /touch-action:\s*none\s*;/, 'drawing surface keeps its drag gesture');

    const overlay = blockFor('.whiteboard-overlay');
    assert.match(overlay, /pointer-events:\s*none\s*;/, 'overlay stays a pointer-transparent cursor layer');
    assert.doesNotMatch(overlay, /touch-action:\s*none\s*;/, 'overlay must not suppress gestures');
});

test('minimap drag handle keeps its gesture block', () => {
    const mini = blockFor('.whiteboard-minimap');
    assert.match(mini, /touch-action:\s*none\s*;/, 'minimap drag handle stays drag-only');
    assert.match(mini, /pointer-events:\s*auto\s*;/, 'minimap stays hit-testable');
});
