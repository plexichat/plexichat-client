// A11Y regression: PlexiScribe ribbon popovers are anchored to their trigger
// button, but showPopover()/closePopover() never touched the trigger. Assistive
// tech could not tell whether the popup was open. The single open path now
// sets aria-haspopup="dialog" + aria-expanded="true" on the anchor, and the
// single close path resets aria-expanded="false". Scalar/attribute assertions
// only -- no happy-dom DOM deep-diff.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showPopover, closePopover } = await import(
    '../../src/js/plexiscribe/toolbar/popovers.js'
);

function trigger(id) {
    const btn = document.createElement('button');
    btn.id = id;
    document.body.appendChild(btn);
    return btn;
}

function content() {
    const el = document.createElement('div');
    el.appendChild(document.createElement('button'));
    return el;
}

afterEach(() => {
    closePopover();
    document.body.innerHTML = '';
});

test('showPopover advertises the popup and its open state on the trigger', () => {
    closePopover();
    const btn = trigger('symbols');
    btn.focus();
    showPopover(btn, content());
    assert.equal(btn.getAttribute('aria-haspopup'), 'dialog', 'trigger advertises a dialog popup');
    assert.equal(btn.getAttribute('aria-expanded'), 'true', 'trigger announces open');
});

test('closePopover resets the trigger expanded state', () => {
    closePopover();
    const btn = trigger('equation');
    showPopover(btn, content());
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    closePopover();
    assert.equal(btn.getAttribute('aria-expanded'), 'false', 'trigger announces closed after dismiss');
});

test('opening another popover retracts the previous trigger', () => {
    closePopover();
    const first = trigger('first');
    const second = trigger('second');
    showPopover(first, content());
    showPopover(second, content());
    assert.equal(first.getAttribute('aria-expanded'), 'false', 'stale trigger must not stay expanded');
    assert.equal(second.getAttribute('aria-expanded'), 'true', 'new trigger announces open');
});

test('Escape dismissal resets the trigger expanded state', async () => {
    closePopover();
    const btn = trigger('date-time');
    showPopover(btn, content());
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    await new Promise((resolve) => setTimeout(resolve, 20));
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(document.querySelectorAll('.plexiscribe-popover').length, 0, 'Escape closed the popover');
    assert.equal(btn.getAttribute('aria-expanded'), 'false', 'trigger announces closed after Escape');
});
