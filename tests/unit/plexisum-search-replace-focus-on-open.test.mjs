// A11Y regression: the PlexiSum local-viewer "Find & Replace" panel is opened
// by a click on the toolbar button. The panel is appended to the end of the
// viewer root, far from that trigger in DOM order, so focus stayed on the
// trigger and keyboard users could neither reach the panel's controls nor
// dismiss it without a long Tab tour. openSearchReplace() now lands focus on
// the panel's Find field on open. Scalar/attribute assertions only -- no DOM
// deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/suite' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.requestAnimationFrame = (cb) => cb();
win.showToast = () => {};
globalThis.showToast = win.showToast;

const { installSearchReplace } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/search-replace.js'
);

function fixture() {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Find & Replace';
    trigger.setAttribute('aria-label', 'Find and replace across sheets');
    trigger.addEventListener('click', () => api.openSearchReplace());
    root.appendChild(trigger);
    document.body.appendChild(root);

    const state = {
        sheets: [{ id: 's1', name: 'One' }],
        activeSheetId: 's1',
        cells: new Map([[0, { value_type: 'text', value: 'alpha' }]]),
        dirty: false,
    };
    const handle = { getViewport: () => ({ cells: [] }), setCell() {} };
    const api = {
        setStatus() {}, updateDirtyUi() {}, commitCellEdit() {},
        selectCell() {}, loadSheet() {},
    };
    installSearchReplace({ state, handle, root, api });
    trigger.focus();
    return { root, trigger };
}

afterEach(() => { document.body.innerHTML = ''; });

test('click-opened Find & Replace panel mounts as a named dialog', () => {
    const { trigger } = fixture();
    assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
    trigger.click();
    const panel = document.querySelector('.plexisum-search-replace');
    assert.ok(panel, 'panel is mounted');
    assert.equal(panel.getAttribute('role'), 'dialog', 'panel is a dialog');
    assert.equal(panel.getAttribute('aria-label'), 'Find and replace across sheets', 'panel has an accessible name');
});

test('click-opened panel moves focus off the trigger into the panel', () => {
    const { trigger } = fixture();
    trigger.click();
    const panel = document.querySelector('.plexisum-search-replace');
    assert.equal(document.activeElement === trigger, false, 'focus left the toolbar trigger');
    assert.equal(panel.contains(document.activeElement), true, 'focus is inside the opened panel');
});

test('focus lands on the Find field so the panel is keyboard navigable', () => {
    const { trigger } = fixture();
    trigger.click();
    const panel = document.querySelector('.plexisum-search-replace');
    const find = panel.querySelector('.psch-find');
    assert.ok(find, 'panel exposes a Find field');
    assert.equal(document.activeElement === find, true, 'focus landed on the Find field');
    const close = panel.querySelector('.psch-close');
    assert.ok(close, 'panel exposes a Close control');
    close.click();
    assert.equal(document.querySelector('.plexisum-search-replace'), null, 'Close dismisses the panel');
});
