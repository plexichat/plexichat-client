// Regression: showPopover() mounts the popover at the very end of <body>, far
// from its ribbon trigger in DOM order. Openers that do not focus their own
// control (spell check, mail merge, date/time) left keyboard focus on the
// trigger, so the only way into the popover was a long Tab tour through the
// rest of the page. showPopover now focuses the popover's first control on
// open. Scalar/attribute assertions only -- no happy-dom DOM deep-diff.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showPopover, closePopover } = await import(
    '../../src/js/plexiscribe/toolbar/popovers.js'
);

function trigger() {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    btn.focus();
    return btn;
}

function contentWith(children) {
    const content = document.createElement('div');
    children.forEach((c) => content.appendChild(c));
    return content;
}

function focusSpy(el) {
    const spy = { calls: 0 };
    const original = el.focus.bind(el);
    el.focus = () => { spy.calls += 1; original(); };
    return spy;
}

afterEach(() => {
    closePopover();
    document.body.innerHTML = '';
});

test('opening a popover moves focus to its first control', () => {
    closePopover();
    const btn = trigger();
    assert.equal(document.activeElement === btn, true, 'trigger focused before open');

    const first = document.createElement('button');
    const second = document.createElement('button');
    const spy = focusSpy(first);
    showPopover(btn, contentWith([first, second]));

    assert.equal(spy.calls > 0, true, 'first control received focus()');
    assert.equal(document.activeElement === first, true, 'focus landed on the first control');
    const pop = document.querySelector('.plexiscribe-popover');
    assert.equal(pop.contains(document.activeElement), true, 'focus is inside the mounted popover');
});

test('a popover with no focusable controls leaves focus alone', () => {
    closePopover();
    const btn = trigger();
    showPopover(btn, document.createElement('div'));
    assert.equal(document.activeElement === btn, true, 'empty popover does not steal focus');
});

test('Escape still dismisses the popover and restores focus to the trigger', async () => {
    closePopover();
    const btn = trigger();
    const spy = focusSpy(btn);
    showPopover(btn, contentWith([document.createElement('button')]));
    assert.equal(document.activeElement === btn, false, 'focus moved into the popover');
    await new Promise((resolve) => setTimeout(resolve, 20));
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(document.querySelectorAll('.plexiscribe-popover').length, 0, 'Escape closed the popover');
    assert.equal(spy.calls > 0, true, 'trigger regained focus on dismissal');
});
