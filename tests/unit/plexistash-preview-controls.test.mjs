import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.fetch = async () => { throw new Error('offline'); };

const {
    MIN_ZOOM,
    MAX_ZOOM,
    createTransformState,
    createPreviewTransformer,
    createPreviewControls,
    resolvePreviewShortcut,
    toggleFullscreen,
} = await import('../../src/js/suite/apps/plexistash/preview-controls.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('createTransformState zooms in steps and clamps to the supported range', () => {
    const state = createTransformState();
    assert.equal(state.zoom, 1);
    assert.equal(state.zoomIn(), 1.25);
    assert.equal(state.zoomIn(), 1.5);
    assert.equal(state.zoomOut(), 1.25);
    assert.equal(state.setZoom(99), MAX_ZOOM);
    assert.equal(state.setZoom(-9), MIN_ZOOM);
    assert.equal(state.setZoom('nonsense'), 1);
    assert.deepEqual(state.reset(), { zoom: 1, rotation: 0 });
});

test('createTransformState rotates left/right modulo 360 and builds a CSS transform', () => {
    const state = createTransformState();
    assert.equal(state.rotateRight(), 90);
    assert.equal(state.rotateRight(), 180);
    assert.equal(state.rotateLeft(), 90);
    assert.equal(state.rotateLeft(), 0);
    assert.equal(state.rotateLeft(), 270);
    state.setZoom(1.5);
    assert.equal(state.toTransform(), 'scale(1.5) rotate(270deg)');
});

test('createPreviewTransformer applies the transform and exposes state via data attrs', () => {
    const stage = document.createElement('div');
    const transformer = createPreviewTransformer(stage);
    transformer.zoomIn();
    transformer.rotateRight();
    assert.match(stage.style.transform, /scale\(1\.25\)/);
    assert.match(stage.style.transform, /rotate\(90deg\)/);
    assert.equal(stage.dataset.previewZoom, '1.25');
    assert.equal(stage.dataset.previewRotation, '90');
    transformer.reset();
    assert.equal(stage.style.transform, 'scale(1) rotate(0deg)');
});

test('createPreviewControls exposes labelled buttons including next/previous', () => {
    const calls = [];
    const controls = createPreviewControls({
        onZoomIn: () => calls.push('in'),
        onZoomOut: () => calls.push('out'),
        onZoomReset: () => calls.push('reset'),
        onRotateLeft: () => calls.push('left'),
        onRotateRight: () => calls.push('right'),
        onFullscreen: () => calls.push('full'),
        onPrevious: () => calls.push('prev'),
        onNext: () => calls.push('next'),
    });
    assert.equal(controls.element.getAttribute('role'), 'toolbar');
    const buttons = controls.element.querySelectorAll('button');
    assert.equal(buttons.length, 8);
    assert.deepEqual(
        Array.from(buttons).map((b) => b.getAttribute('aria-label')),
        [
            'Zoom out', 'Zoom in', 'Reset zoom and rotation', 'Rotate left',
            'Rotate right', 'Toggle fullscreen', 'Previous file', 'Next file',
        ],
    );
    buttons.forEach(click);
    assert.deepEqual(calls, ['out', 'in', 'reset', 'left', 'right', 'full', 'prev', 'next']);
    controls.setZoom(1.75);
    assert.equal(controls.element.querySelector('.plexistash-preview-zoom-readout').textContent, '175%');
});

test('createPreviewControls reports position and disables navigation at the ends', () => {
    const controls = createPreviewControls({});
    const prev = controls.element.querySelector('.plexistash-preview-ctrl-prev');
    const next = controls.element.querySelector('.plexistash-preview-ctrl-next');
    const readout = controls.element.querySelector('.plexistash-preview-nav-readout');
    controls.setNavigation(1, 3);
    assert.equal(readout.textContent, '1 / 3');
    assert.equal(prev.disabled, true);
    assert.equal(next.disabled, false);
    controls.setNavigation(3, 3);
    assert.equal(readout.textContent, '3 / 3');
    assert.equal(prev.disabled, false);
    assert.equal(next.disabled, true);
    controls.setNavigation(1, 0);
    assert.equal(readout.textContent, '');
    assert.equal(prev.disabled, true);
    assert.equal(next.disabled, true);
});

test('resolvePreviewShortcut maps keys to actions and ignores modifiers', () => {
    assert.equal(resolvePreviewShortcut({ key: '+' }), 'zoom-in');
    assert.equal(resolvePreviewShortcut({ key: '-' }), 'zoom-out');
    assert.equal(resolvePreviewShortcut({ key: '0' }), 'reset');
    assert.equal(resolvePreviewShortcut({ key: 'q' }), 'rotate-left');
    assert.equal(resolvePreviewShortcut({ key: 'E' }), 'rotate-right');
    assert.equal(resolvePreviewShortcut({ key: 'f' }), 'fullscreen');
    assert.equal(resolvePreviewShortcut({ key: 'ArrowLeft' }), 'previous');
    assert.equal(resolvePreviewShortcut({ key: ']' }), 'next');
    assert.equal(resolvePreviewShortcut({ key: 'a' }), null);
    assert.equal(resolvePreviewShortcut({ key: 'f', ctrlKey: true }), null);
    assert.equal(resolvePreviewShortcut({ key: 'ArrowRight', metaKey: true }), null);
});

test('toggleFullscreen requests or exits fullscreen and degrades safely', () => {
    let requested = 0;
    let exited = 0;
    const el = document.createElement('div');
    el.requestFullscreen = () => { requested += 1; return Promise.resolve(); };
    assert.equal(toggleFullscreen(el), true);
    assert.equal(requested, 1);
    document.fullscreenElement = el;
    document.exitFullscreen = () => { exited += 1; return Promise.resolve(); };
    assert.equal(toggleFullscreen(el), false);
    assert.equal(exited, 1);
    document.fullscreenElement = null;

    const plain = document.createElement('div');
    assert.equal(toggleFullscreen(plain), false, 'unsupported environments return false');
});

test('viewer wires the controls into a file preview stage with keyboard shortcuts', async () => {
    const { openStashViewer } = await import('../../src/js/suite/apps/plexistash/viewer.js');
    const handle = openStashViewer({
        id: 7,
        item_type: 'file',
        title: 'photo.png',
        metadata: { content_type: 'image/png' },
    });
    assert.ok(document.querySelector('.plexistash-preview-controls'), 'control toolbar rendered');
    const stage = document.querySelector('.plexistash-viewer-stage');
    assert.ok(stage, 'transformable stage rendered');
    click(document.querySelector('[aria-label="Zoom in"]'));
    assert.equal(stage.dataset.previewZoom, '1.25');
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true }));
    assert.equal(stage.dataset.previewZoom, '1', '0-key resets zoom');
    handle.close();
    assert.equal(document.querySelector('.plexistash-preview-controls'), null);
});

test('viewer next/previous buttons and arrow shortcuts call onNavigate', async () => {
    const { openStashViewer } = await import('../../src/js/suite/apps/plexistash/viewer.js');
    const moves = [];
    const handle = openStashViewer(
        { id: 7, item_type: 'file', title: 'photo.png', metadata: {} },
        { onNavigate: (d) => moves.push(d), navigationIndex: 2, navigationTotal: 5 },
    );
    assert.equal(document.querySelector('.plexistash-preview-nav-readout').textContent, '2 / 5');
    click(document.querySelector('[aria-label="Previous file"]'));
    click(document.querySelector('[aria-label="Next file"]'));
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '[', bubbles: true, cancelable: true }));
    assert.deepEqual(moves, [-1, 1, 1, -1]);
    handle.close();
});

test('notes and links do not get a transformable preview stage', async () => {
    const { openStashViewer } = await import('../../src/js/suite/apps/plexistash/viewer.js');
    const handle = openStashViewer({ id: 8, item_type: 'note', title: 'note', metadata: {} });
    assert.equal(document.querySelector('.plexistash-viewer-stage'), null);
    assert.equal(document.querySelector('.plexistash-preview-controls'), null);
    handle.close();
});

test('viewer source no longer relies on native prompt/confirm dialogs', () => {
    const source = fs.readFileSync(new URL('../../src/js/suite/apps/plexistash/viewer.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /window\.prompt|window\.confirm/);
    assert.match(source, /toggleFullscreen/);
    assert.match(source, /resolvePreviewShortcut/);
});
