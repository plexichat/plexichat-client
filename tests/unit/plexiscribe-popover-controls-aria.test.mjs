// A11Y: PlexiScribe ribbon popovers (showPopover/closePopover in
// plexiscribe/toolbar/popovers.js) advertised aria-haspopup="dialog" and
// synced aria-expanded on the trigger, but never named the whole popover
// via aria-controls -- and the popover carried no id to name. Same shape as
// the artifacts create-menu, whiteboard Templates, and PlexiStash card-menu
// fixes. The popover node is removed (not hidden) on close, so
// aria-controls is painted on open and removed on every close path instead
// of dangling at a missing id. Scalar/attribute assertions only.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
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

function assertClosedNoStaleControls(btn, label) {
    assert.equal(btn.getAttribute('aria-expanded'), 'false', `${label}: collapsed`);
    assert.equal(btn.getAttribute('aria-haspopup'), 'dialog', `${label}: still announces a dialog popup`);
    assert.equal(btn.getAttribute('aria-controls'), null, `${label}: no stale aria-controls to a removed popover`);
    assert.equal(document.querySelectorAll('.plexiscribe-popover').length, 0, `${label}: popover removed`);
}

afterEach(() => {
    closePopover();
    document.body.innerHTML = '';
});

test('showPopover names the whole popover on the trigger via aria-controls', () => {
    const btn = trigger('symbols');
    assert.equal(btn.getAttribute('aria-controls'), null, 'no aria-controls before the popover exists');
    btn.focus();
    showPopover(btn, content());
    const pop = document.querySelector('.plexiscribe-popover');
    assert.ok(pop, 'popover rendered on open');
    assert.equal(pop.getAttribute('role'), 'dialog');
    assert.ok(pop.id, 'popover carries an id to name');
    assert.equal(btn.getAttribute('aria-controls'), pop.id, 'aria-controls names the whole popover');
    assert.equal(btn.getAttribute('aria-controls').trim().split(/\s+/).length, 1, 'exactly one controlled target');
    assert.equal(document.getElementById(btn.getAttribute('aria-controls')) === pop, true,
        'aria-controls resolves to the popover element');
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    assert.equal(btn.getAttribute('aria-haspopup'), 'dialog');
});

test('closePopover clears aria-controls with aria-expanded', () => {
    const btn = trigger('equation');
    showPopover(btn, content());
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    closePopover();
    assertClosedNoStaleControls(btn, 'closePopover');
});

test('Escape dismissal clears aria-controls with aria-expanded', async () => {
    const btn = trigger('thesaurus');
    showPopover(btn, content());
    assert.ok(btn.getAttribute('aria-controls'), 'controls painted while open');
    await new Promise((resolve) => setTimeout(resolve, 20));
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assertClosedNoStaleControls(btn, 'Escape');
});

test('outside mousedown clears aria-controls with aria-expanded', async () => {
    const btn = trigger('mail-merge');
    showPopover(btn, content());
    assert.ok(btn.getAttribute('aria-controls'), 'controls painted while open');
    await new Promise((resolve) => setTimeout(resolve, 20));
    document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    assertClosedNoStaleControls(btn, 'outside mousedown');
});

test('opening another popover retracts the previous trigger controls', () => {
    const first = trigger('first');
    const second = trigger('second');
    showPopover(first, content());
    showPopover(second, content());
    assert.equal(first.getAttribute('aria-expanded'), 'false', 'superseded trigger: collapsed');
    assert.equal(first.getAttribute('aria-controls'), null, 'superseded trigger: no stale aria-controls');
    const pop = document.querySelector('.plexiscribe-popover');
    assert.ok(pop, 'new popover rendered');
    assert.equal(second.getAttribute('aria-controls'), pop.id, 'new trigger names the live popover');
    assert.equal(document.getElementById(second.getAttribute('aria-controls')) === pop, true,
        'new trigger controls resolve to the live popover');
    assert.equal(second.getAttribute('aria-expanded'), 'true');
});
