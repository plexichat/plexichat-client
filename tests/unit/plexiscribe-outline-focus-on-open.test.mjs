// Regression: the PlexiScribe Document map (outline) side panel is opened by a
// click on the ribbon "Document map" button. The panel is appended to the page
// container, far from that trigger in DOM order, so focus stayed on the ribbon
// button and keyboard users could neither reach the outline rows nor dismiss
// the panel without a long Tab tour. renderOutline() now lands focus on the
// panel's Close control on open. Scalar/attribute assertions only -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.NodeFilter = win.NodeFilter;

const outline = await import('../../src/js/plexiscribe/outline.js');

function fixture() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'plexiscribe-page-container';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<h1>Introduction</h1><p>Intro text.</p><h2>Background</h2><p>More.</p>';
    container.appendChild(editor);
    document.body.appendChild(container);
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Document map';
    document.body.appendChild(trigger);
    trigger.focus();
    return { container, editor, trigger };
}

test('click-opened document map panel mounts as a named complementary side panel', () => {
    const { trigger } = fixture();
    assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
    const panel = outline.toggleOutline();
    assert.ok(panel, 'panel rendered');
    assert.equal(panel.id, 'plexiscribe-outline-panel', 'panel id');
    assert.equal(panel.getAttribute('role'), 'complementary', 'side-panel role');
    assert.equal(panel.getAttribute('aria-label'), 'Document map', 'accessible name');
});

test('click-opened document map panel moves focus off the trigger into the panel', () => {
    const { trigger } = fixture();
    const panel = outline.toggleOutline();
    assert.ok(panel, 'panel rendered');
    assert.equal(document.activeElement === trigger, false, 'focus left the ribbon trigger');
    assert.equal(panel.contains(document.activeElement), true, 'focus is inside the opened panel');
});

test('focus lands on Close so the panel is navigable and keyboard dismissible', () => {
    const { trigger } = fixture();
    const panel = outline.toggleOutline();
    const close = panel.querySelector('[aria-label="Close document map"]');
    assert.ok(close, 'panel exposes a Close control');
    assert.equal(document.activeElement === close, true, 'focus landed on the Close control');
    close.click();
    assert.equal(document.getElementById('plexiscribe-outline-panel'), null, 'focused Close dismisses the panel');
});
