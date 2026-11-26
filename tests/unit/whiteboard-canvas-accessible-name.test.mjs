/**
 * A11y regression (WCAG 1.1.1 / 4.1.2): the main whiteboard drawing canvas is
 * a visual surface. Without a text alternative assistive tech announces a bare
 * canvas/graphic with no idea what it represents. The standard-template builder
 * in src/js/whiteboard/open-close.js already exposes it as
 * role="img" aria-label="Whiteboard canvas", but the two builders in
 * src/js/whiteboard/lifecycle.js (Artifact Panel + fallback modal) shipped the
 * same canvas with no accessible name.
 *
 * Scalar source-contract assertions only -- no happy-dom DOM construction or
 * deep-diff (see scripts/run-node-test.mjs for why that is unsafe here). These
 * fail on the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function src(rel) {
    return readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

// Matches the main drawing canvas template in both builders, e.g.
// '<canvas id="' + MODAL_ID + '-canvas" ...></canvas>'
function mainCanvasTags(text) {
    return text.match(/<canvas\b[^>]*\bid="' \+ MODAL_ID \+ '-canvas"[^>]*>/g) || [];
}

const LIFECYCLE = src('src/js/whiteboard/lifecycle.js');

test('both lifecycle builders render the main whiteboard drawing canvas', () => {
    const tags = mainCanvasTags(LIFECYCLE);
    assert.equal(tags.length, 2, 'expected the panel and fallback-modal canvas templates');
});

test('every lifecycle whiteboard canvas exposes a text alternative', () => {
    const tags = mainCanvasTags(LIFECYCLE);
    assert.equal(tags.length, 2, 'expected the panel and fallback-modal canvas templates');
    tags.forEach((tag, i) => {
        assert.match(tag, /class="whiteboard-canvas"/, `canvas #${i + 1} keeps its styling class`);
        assert.match(tag, /\brole="img"/, `canvas #${i + 1} is exposed as a graphic`);
        assert.match(tag, /\baria-label="Whiteboard canvas"/, `canvas #${i + 1} has a meaningful name`);
        assert.doesNotMatch(tag, /\baria-hidden\b/, `canvas #${i + 1} is not hidden from assistive tech`);
    });
});

test('lifecycle canvas name stays consistent with the open-close.js template', () => {
    const openClose = src('src/js/whiteboard/open-close.js');
    assert.match(
        openClose,
        /<canvas\b[^>]*\bid="' \+ MODAL_ID \+ '-canvas"[^>]*\brole="img"[^>]*\baria-label="Whiteboard canvas"/,
        'the already-labeled standard template must keep its accessible name',
    );
});
