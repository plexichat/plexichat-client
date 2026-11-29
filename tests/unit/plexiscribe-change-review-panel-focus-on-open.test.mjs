// Regression: the PlexiScribe change-review side panel is opened by a click
// on the ribbon "Review" button. The panel is appended to <body>, far from
// that trigger in DOM order, so focus stayed on the ribbon button and keyboard
// users could neither reach the review rows nor dismiss the panel without a
// long Tab tour. openChangeReview() now lands focus on the panel's Close
// control on open. Scalar/attribute assertions only -- no DOM deep-diff.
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

test('click-opened change-review panel mounts as a named complementary side panel', () => {
    const { api, trigger } = fixture();
    assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
    const panel = api.openChangeReview();
    assert.ok(panel, 'panel rendered');
    assert.equal(panel.id, 'plexiscribe-change-review-panel', 'panel id');
    assert.equal(panel.getAttribute('role'), 'complementary', 'side-panel role');
});

test('click-opened change-review panel moves focus off the ribbon trigger into the panel', () => {
    const { api, trigger } = fixture();
    const panel = api.openChangeReview();
    assert.equal(document.activeElement === trigger, false, 'focus left the ribbon trigger');
    assert.equal(panel.contains(document.activeElement), true, 'focus is inside the opened panel');
});

test('focus lands on Close so the panel is keyboard navigable and dismissible', () => {
    const { api } = fixture();
    const panel = api.openChangeReview();
    const close = panel.querySelector('[aria-label="Close change review"]');
    assert.ok(close, 'panel exposes a Close control');
    assert.equal(document.activeElement === close, true, 'focus landed on the Close control');
    close.click();
    assert.equal(document.getElementById('plexiscribe-change-review-panel'), null, 'focused Close dismisses the panel');
});
