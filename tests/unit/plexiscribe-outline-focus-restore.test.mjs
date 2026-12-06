// Regression: the PlexiScribe document map moves focus into its Close control
// on open, but dismissing it removed that focused node and dropped focus to
// <body>. Like the app's dialogs and ribbon popovers, closing the panel must
// return focus to the control that opened it. Scalar/boolean assertions only.
import test, { afterEach } from 'node:test';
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
    editor.innerHTML = '<h1>Introduction</h1><p>Text.</p><h2>Background</h2>';
    container.appendChild(editor);
    document.body.appendChild(container);
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Document map';
    document.body.appendChild(trigger);
    trigger.focus();
    return { container, editor, trigger };
}

function spyFocus(el) {
    const spy = { calls: 0 };
    const original = el.focus.bind(el);
    el.focus = () => { spy.calls += 1; original(); };
    return spy;
}

afterEach(() => {
    outline.closeOutline();
    document.body.innerHTML = '';
});

test('Close button returns focus to the ribbon trigger that opened the panel', () => {
    const { trigger } = fixture();
    const spy = spyFocus(trigger);
    const panel = outline.toggleOutline();
    assert.ok(panel, 'panel rendered');
    assert.equal(panel.contains(document.activeElement), true, 'focus moved into the panel');

    const close = panel.querySelector('[aria-label="Close document map"]');
    close.click();

    assert.equal(document.getElementById('plexiscribe-outline-panel'), null, 'panel dismissed');
    assert.equal(spy.calls > 0, true, 'focus() called on the opener after Close');
    assert.equal(document.activeElement === trigger, true, 'focus returned to the ribbon trigger');
});

test('toggling the panel off returns focus to the opener', () => {
    const { trigger } = fixture();
    const spy = spyFocus(trigger);
    outline.toggleOutline();
    assert.ok(document.getElementById('plexiscribe-outline-panel'), 'panel open');

    assert.equal(outline.toggleOutline(), null, 'second toggle closes the panel');
    assert.equal(spy.calls > 0, true, 'focus() called on the opener on toggle-off');
    assert.equal(document.activeElement === trigger, true, 'focus back on the trigger');
});

test('closing with a detached opener is safe and skips focus', () => {
    const { trigger } = fixture();
    const spy = spyFocus(trigger);
    outline.toggleOutline();
    trigger.parentNode.removeChild(trigger);

    let threw = false;
    try { outline.closeOutline(); } catch { threw = true; }
    assert.equal(threw, false, 'close does not throw for a detached opener');
    assert.equal(document.getElementById('plexiscribe-outline-panel'), null, 'panel still closes');
    assert.equal(spy.calls, 0, 'no focus() call on the removed opener');
});
