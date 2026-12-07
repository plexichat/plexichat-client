// Regression: showPopover()/closePopover() in the Plexiscribe ribbon never
// remembered which control opened a popover. Dismissing it with Escape or an
// outside click removed the focused node and left focus on <body>, so keyboard
// users lost their place in the ribbon. (Every other modal primitive in the
// client -- ui/modal.js, ui/dialog.js, context-menu.js, palette-core.js --
// already restores focus to its opener.) The popover now records its opener on
// open and calls focus() on it on close. Scalar/boolean assertions only -- no
// happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showPopover, closePopover } = await import(
    '../../src/js/plexiscribe/toolbar/popovers.js'
);

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

function openerButton(id) {
    const btn = document.createElement('button');
    btn.id = id;
    document.body.appendChild(btn);
    btn.focus();
    return btn;
}

// Spy on focus() so the assertion is a deterministic scalar, independent of
// happy-dom's activeElement timing around synthetic event dispatch.
function spyFocus(el) {
    const spy = { calls: 0 };
    const original = el.focus.bind(el);
    el.focus = () => { spy.calls += 1; original(); };
    return spy;
}

function makeContent() {
    const content = document.createElement('div');
    content.appendChild(document.createElement('input'));
    return content;
}

function keydown(key) {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
}

afterEach(() => {
    closePopover();
    document.body.innerHTML = '';
});

test('Escape dismissal restores focus to the popover trigger', async () => {
    closePopover();
    const btn = openerButton('escape-trigger');
    const spy = spyFocus(btn);
    assert.equal(document.activeElement === btn, true, 'trigger focused before opening');

    const content = makeContent();
    showPopover(btn, content);
    content.querySelector('input').focus();
    assert.equal(document.activeElement === btn, false, 'focus moved into the popover');

    await flush(); // let the deferred document listeners arm
    keydown('Escape');

    assert.equal(document.querySelectorAll('.plexiscribe-popover').length === 0, true,
        'Escape closed the popover');
    assert.equal(spy.calls > 0, true,
        'focus() was called on the trigger after Escape');
});

test('outside-click dismissal restores focus to the trigger', async () => {
    closePopover();
    const btn = openerButton('outside-trigger');
    const spy = spyFocus(btn);
    const content = makeContent();
    showPopover(btn, content);
    content.querySelector('input').focus();
    await flush();

    document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));

    assert.equal(document.querySelectorAll('.plexiscribe-popover').length === 0, true,
        'outside click closed the popover');
    assert.equal(spy.calls > 0, true,
        'focus() was called on the trigger after outside click');
});

test('a new popover uses its own opener, not a stale reference from a previous one', async () => {
    closePopover();
    const first = openerButton('first-trigger');
    const firstSpy = spyFocus(first);
    showPopover(first, makeContent());
    closePopover();
    assert.equal(firstSpy.calls > 0, true, 'first opener received focus on close');

    const second = openerButton('second-trigger');
    const secondSpy = spyFocus(second);
    showPopover(second, makeContent());
    await flush();
    keydown('Escape');

    assert.equal(secondSpy.calls > 0, true, 'the second opener received focus');
    assert.equal(firstSpy.calls === 1, true, 'the stale first opener was not re-focused');
});

test('closing after the trigger is detached from the DOM is safe and skips focus', async () => {
    closePopover();
    const btn = openerButton('detached-trigger');
    const spy = spyFocus(btn);
    showPopover(btn, makeContent());
    await flush();
    btn.parentNode.removeChild(btn);

    let threw = false;
    try { closePopover(); } catch (error) { threw = true; }
    assert.equal(threw, false, 'close does not throw when the opener was removed');
    assert.equal(document.querySelectorAll('.plexiscribe-popover').length === 0, true,
        'the popover is removed even when its opener is detached');
    assert.equal(spy.calls === 0, true,
        'no focus() call on a detached opener');
});
