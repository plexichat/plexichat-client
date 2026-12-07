// A11Y regression: the PlexiSum cell-comments panel is opened by a click on the
// Comments toolbar button. The trigger sits outside the side panel in DOM
// order, so focus stayed on it and keyboard users could neither reach the
// panel's controls nor dismiss it without a long Tab tour. openCommentsPanel()
// now lands focus on the panel's Close control on open.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/suite' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent;
globalThis.requestAnimationFrame = (cb) => cb();
window.showToast = () => {};
globalThis.showToast = window.showToast;
// The panel fires a fire-and-forget comments load. Keep it instant and empty
// so the behavioural assertions below stay deterministic and scalar.
globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    headers: { get: () => null },
    json: async () => ({ items: [] }),
});

const { installViewPanels } = await import('../../src/js/suite/apps/plexisum/workspace/panels-views.js');

function makeHarness() {
    const state = {
        selectedRow: 0,
        selectedColumn: 0,
        title: 'Book1',
        workbookId: 'w1',
        activeSheetId: 's1',
        commentsPanel: null,
        hiddenRows: new Set(),
        hiddenColumns: new Set(),
    };
    const root = document.createElement('div');
    document.body.appendChild(root);
    const api = { setStatus() {} };
    installViewPanels({ state, root, api });
    return { state, root, api };
}

function focusTrigger() {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Comments';
    document.body.appendChild(trigger);
    trigger.focus();
    return trigger;
}

afterEach(() => { document.body.innerHTML = ''; });

test('a click-opened comments panel mounts as a dialog', async () => {
    const { api } = makeHarness();
    focusTrigger();
    await api.openCommentsPanel();
    const panel = document.querySelector('.plexisum-panel');
    assert.ok(panel, 'panel is mounted');
    assert.equal(panel.getAttribute('role'), 'dialog', 'panel is a dialog');
    assert.equal(panel.getAttribute('aria-label'), 'Cell comments', 'panel has an accessible name');
});

test('a click-opened comments panel moves focus off the trigger into the panel', async () => {
    const { api } = makeHarness();
    const trigger = focusTrigger();
    assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
    await api.openCommentsPanel();
    const panel = document.querySelector('.plexisum-panel');
    assert.equal(document.activeElement === trigger, false, 'focus left the toolbar trigger');
    assert.equal(panel.contains(document.activeElement), true, 'focus is inside the opened panel');
});

test('focus lands on the panel Close control so it is dismissible from the keyboard', async () => {
    const { api } = makeHarness();
    focusTrigger();
    await api.openCommentsPanel();
    const panel = document.querySelector('.plexisum-panel');
    const close = panel.querySelector('.plexisum-panel-close');
    assert.ok(close, 'panel exposes a Close control');
    assert.equal(document.activeElement === close, true, 'focus landed on the Close control');
    close.click();
    assert.equal(document.querySelector('.plexisum-panel'), null, 'focused Close control dismisses the panel');
});
