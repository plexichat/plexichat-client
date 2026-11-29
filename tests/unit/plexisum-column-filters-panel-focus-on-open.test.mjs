// A11Y regression: the PlexiSum "Column filters" side panel is opened by a
// click on the toolbar Filter button (or a column-header filter button). The
// trigger sits outside the panel in DOM order, so focus stayed on it and
// keyboard users could neither reach the panel's controls nor dismiss it
// without a long Tab tour. openFilterPanel() now lands focus on the panel's
// Close control on open. Scalar/attribute assertions only -- no DOM deep-diff.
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

const { installViewPanels } = await import('../../src/js/suite/apps/plexisum/workspace/panels-views.js');

function makeHarness() {
    const state = { filters: [], filterPanel: null };
    const root = document.createElement('div');
    document.body.appendChild(root);
    const api = {
        setStatus() {},
        loadViewport() {},
        parseFilterColumn() { return 0; },
        filterDescription() { return ''; },
    };
    installViewPanels({ state, root, api });
    return { state, root, api };
}

function focusTrigger() {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Filter';
    document.body.appendChild(trigger);
    trigger.focus();
    return trigger;
}

afterEach(() => { document.body.innerHTML = ''; });

test('click-opened column filters panel mounts as a dialog', async () => {
    const { api } = makeHarness();
    focusTrigger();
    await api.openFilterPanel();
    const panel = document.querySelector('.plexisum-panel');
    assert.ok(panel, 'panel is mounted');
    assert.equal(panel.getAttribute('role'), 'dialog', 'panel is a dialog');
    assert.equal(panel.getAttribute('aria-label'), 'Column filters', 'panel has an accessible name');
});

test('click-opened column filters panel moves focus off the trigger into the panel', async () => {
    const { api } = makeHarness();
    const trigger = focusTrigger();
    assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
    await api.openFilterPanel();
    const panel = document.querySelector('.plexisum-panel');
    assert.equal(document.activeElement === trigger, false, 'focus left the toolbar trigger');
    assert.equal(panel.contains(document.activeElement), true, 'focus is inside the opened panel');
});

test('focus lands on the panel Close control so it is dismissible from the keyboard', async () => {
    const { api } = makeHarness();
    focusTrigger();
    await api.openFilterPanel();
    const panel = document.querySelector('.plexisum-panel');
    const close = panel.querySelector('.plexisum-panel-close');
    assert.ok(close, 'panel exposes a Close control');
    assert.equal(document.activeElement === close, true, 'focus landed on the Close control');
    close.click();
    assert.equal(document.querySelector('.plexisum-panel'), null, 'focused Close control dismisses the panel');
});
