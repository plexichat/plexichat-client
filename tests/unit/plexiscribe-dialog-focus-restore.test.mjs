// Regression: the PlexiScribe dialog overlay was hidden on Cancel / backdrop
// click with a focused input still inside it, dropping focus to <body>. Its
// deferred input-focus timer could also fire after close and steal focus back
// to a hidden node. Closing must return focus to the control that opened the
// dialog. Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    showFindReplace,
    showInsertImage,
    showInsertTable,
} = await import('../../src/js/plexiscribe/dialogs.js');

const flush = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeTrigger(id) {
    const btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    document.body.appendChild(btn);
    btn.focus();
    return btn;
}

function spyFocus(el) {
    const spy = { calls: 0 };
    const original = el.focus.bind(el);
    el.focus = () => { spy.calls += 1; original(); };
    return spy;
}

function makeEditor() {
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    document.body.appendChild(editor);
    return editor;
}

afterEach(() => {
    document.getElementById('plexiscribe-dialog-overlay')?.remove();
    document.body.innerHTML = '';
});

test('PlexiScribe dialog overlay is named by its visible heading', () => {
    makeTrigger('name-trigger');
    makeEditor();
    showFindReplace(document.querySelector('.plexiscribe-editor'));

    const overlay = document.getElementById('plexiscribe-dialog-overlay');
    assert.equal(overlay.getAttribute('role'), 'dialog');
    assert.equal(overlay.getAttribute('aria-modal'), 'true');
    assert.equal(overlay.getAttribute('aria-labelledby'), 'plexiscribe-dialog-title');
    const heading = document.getElementById('plexiscribe-dialog-title');
    assert.ok(heading, 'aria-labelledby target is rendered');
    assert.equal(heading.tagName.toLowerCase(), 'h3');
    assert.match(heading.textContent, /Find & Replace/);

    // Every dialog rendered into this shared overlay exposes the same title id.
    const src = readFileSync(
        new URL('../../src/js/plexiscribe/dialogs.js', import.meta.url),
        'utf8',
    );
    assert.equal((src.match(/<h3 id="plexiscribe-dialog-title">/g) || []).length, 5,
        'all five dialog headings carry the stable title id');
});

test('Find & Replace Close button restores focus to the opener', () => {
    const trigger = makeTrigger('find-trigger');
    const spy = spyFocus(trigger);
    makeEditor();

    showFindReplace(document.querySelector('.plexiscribe-editor'));
    const closeBtn = document.getElementById('plexiscribe-dialog-close');
    assert.ok(closeBtn, 'Close button rendered');
    closeBtn.click();

    const overlay = document.getElementById('plexiscribe-dialog-overlay');
    assert.equal(overlay.classList.contains('hidden'), true, 'dialog closed');
    assert.equal(spy.calls > 0, true, 'focus() called on the opener after close');
    assert.equal(document.activeElement === document.body, false, 'focus did not fall to <body>');
});

test('backdrop click restores focus to the opener', () => {
    const trigger = makeTrigger('find-backdrop-trigger');
    const spy = spyFocus(trigger);
    makeEditor();

    showFindReplace(document.querySelector('.plexiscribe-editor'));
    const overlay = document.getElementById('plexiscribe-dialog-overlay');
    overlay.click();

    assert.equal(overlay.classList.contains('hidden'), true, 'backdrop closed the dialog');
    assert.equal(spy.calls > 0, true, 'focus() called on the opener after backdrop click');
});

test('Insert Image Cancel restores focus to the opener', () => {
    const trigger = makeTrigger('image-trigger');
    const spy = spyFocus(trigger);
    makeEditor();

    showInsertImage({ element: makeEditor() }, 'https://example.com/i.png', '');
    const closeBtn = document.getElementById('plexiscribe-dialog-close');
    assert.ok(closeBtn, 'Cancel button rendered');
    closeBtn.click();

    assert.equal(spy.calls > 0, true, 'focus() called on the opener after Cancel');
});

test('Insert Table Cancel restores focus to the opener', () => {
    const trigger = makeTrigger('table-trigger');
    const spy = spyFocus(trigger);

    showInsertTable(null, 3, 3);
    const closeBtn = document.getElementById('plexiscribe-dialog-close');
    assert.ok(closeBtn, 'Cancel button rendered');
    closeBtn.click();

    assert.equal(spy.calls > 0, true, 'focus() called on the opener after Cancel');
});

test('a deferred input focus timer is cancelled on close and does not steal focus back', async () => {
    const trigger = makeTrigger('defer-trigger');
    const spy = spyFocus(trigger);
    makeEditor();

    showFindReplace(document.querySelector('.plexiscribe-editor'));
    const input = document.getElementById('plexiscribe-find-input');
    const inputSpy = spyFocus(input);
    document.getElementById('plexiscribe-dialog-close').click();

    await flush(80); // longer than the 50ms deferred focus

    assert.equal(spy.calls, 1, 'opener focused exactly once, after close');
    assert.equal(inputSpy.calls, 0, 'the hidden input was not focused after close');
    assert.equal(document.activeElement === trigger, true, 'focus stayed on the opener');
});

test('a detached opener is skipped without throwing', () => {
    const trigger = makeTrigger('detached-trigger');
    const spy = spyFocus(trigger);
    makeEditor();

    showFindReplace(document.querySelector('.plexiscribe-editor'));
    trigger.parentNode.removeChild(trigger);

    let threw = false;
    try {
        document.getElementById('plexiscribe-dialog-close').click();
    } catch {
        threw = true;
    }
    assert.equal(threw, false, 'close does not throw when the opener was removed');
    assert.equal(spy.calls, 0, 'no focus() call on a detached opener');
    assert.equal(document.getElementById('plexiscribe-dialog-overlay').classList.contains('hidden'), true,
        'the dialog still closes');
});
