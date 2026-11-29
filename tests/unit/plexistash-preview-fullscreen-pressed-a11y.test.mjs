/**
 * A11Y regression: the PlexiStash preview toolbar's fullscreen control is an
 * icon-only toggle, but its label ("Toggle fullscreen") never changed and it
 * exposed no aria-pressed, so assistive tech could not tell whether the viewer
 * was fullscreen. Scalar source-contract + attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.fetch = async () => { throw new Error('offline'); };

const CONTROLS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/preview-controls.js', import.meta.url), 'utf8',
);
const VIEWER = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/viewer.js', import.meta.url), 'utf8',
);
const { createPreviewControls } = await import('../../src/js/suite/apps/plexistash/preview-controls.js');

test('fullscreen toolbar button declares a pressed state at creation', () => {
    assert.match(CONTROLS, /fullscreenBtn\.setAttribute\('aria-pressed', 'false'\)/);
    const controls = createPreviewControls({});
    const btn = controls.element.querySelector('.plexistash-preview-ctrl-fullscreen');
    assert.ok(btn, 'fullscreen control exists');
    assert.equal(btn.getAttribute('aria-label'), 'Toggle fullscreen');
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
});

test('viewer keeps fullscreen aria-pressed in sync with document.fullscreenElement', () => {
    const HELPER = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/fullscreen-aria.js', import.meta.url), 'utf8',
    );
    assert.match(VIEWER, /document\.addEventListener\('fullscreenchange', syncFullscreen\)/);
    assert.match(VIEWER, /document\.removeEventListener\('fullscreenchange', syncFullscreen\)/);
    assert.match(VIEWER, /setFullscreenPressed\(fullscreenBtn, isFullscreen\(document, body\)\)/);
    assert.match(HELPER, /button\.setAttribute\('aria-pressed', value\)/);
    assert.match(HELPER, /element\.contains\(doc\.fullscreenElement\)/);
});

test('fullscreenchange updates the pressed state both ways', async () => {
    const { openStashViewer } = await import('../../src/js/suite/apps/plexistash/viewer.js');
    const handle = openStashViewer({ id: 7, item_type: 'file', title: 'clip.mp4', metadata: {} });
    const btn = document.querySelector('.plexistash-preview-ctrl-fullscreen');
    assert.ok(btn, 'viewer renders the fullscreen control');
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
    const body = document.querySelector('.plexistash-viewer-body');
    document.fullscreenElement = body;
    document.dispatchEvent(new window.Event('fullscreenchange'));
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
    document.fullscreenElement = null;
    document.dispatchEvent(new window.Event('fullscreenchange'));
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
    handle.close();
});
