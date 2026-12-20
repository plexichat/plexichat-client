/**
 * WCAG 1.4.10 reflow guard for the PlexiStash file-viewer body.
 *
 * openStashViewer() (js/suite/apps/plexistash/viewer.js) mounts the preview
 * control toolbar and the media stage as the two children of
 * `.plexistash-viewer-body`, inside the 90vh-capped, `overflow: hidden`
 * `.plexistash-viewer`. The body was a flex *row*: the toolbar's
 * `width: 100%` basis consumed the row while the stage's `flex: 1` (basis 0)
 * plus `overflow: auto` (zero automatic minimum size) left it 0px wide, so
 * image/video/audio previews never painted at any zoom. The body also pinned
 * a hard 240px floor, which on short viewports (200% zoom) exceeds the capped
 * dialog and clips the bottom of the stage. The scoped rules stack the
 * children, keep the toolbar at its natural height and let the body shrink
 * below the old floor.
 *
 * Scalar string assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/viewer.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the live viewer mounts the toolbar and the stage inside the body', () => {
    assert.match(JS, /controlsWrap\.className = 'plexistash-viewer-controls-wrap';/);
    assert.match(JS, /stage\.className = 'plexistash-viewer-stage';/);
    assert.match(
        JS,
        /body\.append\(controlsWrap, stage\);/,
        'the toolbar is mounted before the stage in the same body',
    );
    assert.match(JS, /createPreviewControls\(/, 'the toolbar is the multi-segment preview control bar');
});

test('the viewer frame stays 90vh-capped and clipped', () => {
    const viewer = blockFor('.plexistash-viewer');
    assert.match(viewer, /max-height:\s*90vh\s*;/, 'the dialog is capped to the viewport');
    assert.match(viewer, /overflow:\s*hidden\s*;/, 'the dialog clips its overflow');

    const body = blockFor('.plexistash-viewer-body');
    assert.match(body, /display:\s*flex\b/, 'the body is the toolbar/stage flex container');
    assert.match(body, /min-height:\s*240px\s*;/, 'the reviewed desktop floor is still documented');
    assert.match(body, /overflow:\s*auto\s*;/, 'the body keeps its own scrollport');
});

test('the body stacks the toolbar over the stage instead of splitting the row', () => {
    const body = blockFor('.plexistash-viewer .plexistash-viewer-body');
    assert.match(body, /flex-direction:\s*column\s*;/, 'children must stack vertically');
    assert.doesNotMatch(body, /flex-direction:\s*row\b/, 'the squeezing row layout must be gone');
});

test('the 240px floor shrinks at 200% zoom so the stage is not clipped', () => {
    const body = blockFor('.plexistash-viewer .plexistash-viewer-body');
    assert.match(body, /min-height:\s*0\s*;/, 'the body may shrink below the old floor');
    assert.doesNotMatch(body, /min-height:\s*240px\s*;/, 'the hard floor must not survive the override');
});

test('the toolbar keeps its natural height and the stage owns the rest', () => {
    const wrap = blockFor('.plexistash-viewer .plexistash-viewer-controls-wrap');
    assert.match(wrap, /flex:\s*0 0 auto\s*;/, 'the control bar must not be squeezed by the stage');

    const baseWrap = blockFor('.plexistash-viewer-controls-wrap');
    assert.match(baseWrap, /width:\s*100%\s*;/, 'the toolbar spans the viewer width');
    assert.match(baseWrap, /justify-content:\s*center\s*;/, 'the toolbar stays centered');

    const stage = blockFor('.plexistash-viewer-stage');
    assert.match(stage, /flex:\s*1\b/, 'the stage absorbs the remaining height');
    assert.match(stage, /min-height:\s*0\s*;/, 'the stage may shrink to the available space');
    assert.match(stage, /overflow:\s*auto\s*;/, 'oversized media scrolls inside the stage');
});

test('the fix is geometry-only: no colour declarations', () => {
    for (const selector of [
        '.plexistash-viewer .plexistash-viewer-body',
        '.plexistash-viewer .plexistash-viewer-controls-wrap',
    ]) {
        assert.doesNotMatch(
            blockFor(selector),
            /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i,
            `${selector} must not introduce a colour`,
        );
    }
});
