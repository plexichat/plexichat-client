// Regression: openChangeReview() lands focus on the panel's Close control, but
// closing the panel removed that focused node from the DOM and left keyboard
// focus on <body>, stranding the user far from the ribbon Review trigger that
// opened it. Every dismissal path (Close, Accept all, Reject all) now returns
// focus to the control that was focused when the panel opened.
// Boolean/identity assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;

const { createAnnotations } = await import('../../src/js/plexiscribe/annotations.js');

function fixture() {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.innerHTML = '<p data-block-id="b1">Hello <ins data-tc-author="Ann">brave</ins> <del data-tc-author="Bob">old</del> world</p>';
    document.body.appendChild(editor);
    const state = {
        comments: [], readOnly: false, editor: { element: editor },
        trackRecords: [], trackChanges: false, dirty: false,
    };
    const api = createAnnotations({
        MODAL_ID: 'plexiscribe-modal', state,
        $: (id) => document.getElementById(id),
        currentUserId: () => 'u1', currentUserName: () => 'Tester',
        persistSnapshot() {}, formatTimestamp: (ts) => String(ts),
    });
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Review';
    document.body.appendChild(trigger);
    trigger.focus();
    return { api, trigger };
}

afterEach(() => { document.body.innerHTML = ''; });

test('dismissing the change-review panel returns focus to the Review trigger', () => {
    const { api, trigger } = fixture();
    const panel = api.openChangeReview();
    const close = panel.querySelector('[aria-label="Close change review"]');
    assert.equal(document.activeElement === close, true, 'focus is inside the opened panel');
    close.click();
    assert.equal(document.getElementById('plexiscribe-change-review-panel'), null, 'Close dismisses the panel');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opening control, not <body>');
});

test('Accept all dismisses the panel and restores focus to the Review trigger', () => {
    const { api, trigger } = fixture();
    const panel = api.openChangeReview();
    const acceptAll = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Accept all');
    assert.ok(acceptAll, 'panel exposes an Accept all control');
    acceptAll.click();
    assert.equal(document.getElementById('plexiscribe-change-review-panel'), null, 'Accept all dismisses the panel');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opening control, not <body>');
});
