// A11Y regression: the PlexiSum "Versions & snapshots", "Share workbook" and
// "Range permissions" panels are hand-built dialogs that move focus to their
// Close button on open. They never handed it back: closing one detached the
// focused node and left document.activeElement on <body>, so keyboard and
// screen-reader users restarted from the top of the workspace. The sibling
// permission-matrix dialog already restores its opener; these three now use a
// shared closeSharingPanel() helper that removes the panel and refocuses the
// opener only while it is still connected.
// Attribute/identity assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://example.test/' });
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};
// The panels' real loaders are part of the api object under test; answer them
// locally instead of letting the retrying request layer hit the network.
globalThis.fetch = async () => new Response('{"items":[]}', {
    status: 200,
    headers: { 'content-type': 'application/json' },
});

const { installSharingPanels } = await import(
    '../../src/js/suite/apps/plexisum/workspace/panels-sharing.js'
);

function setup() {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    document.body.appendChild(root);
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open panel';
    root.appendChild(opener);
    opener.focus();
    const api = {
        loadGrants: async () => {},
        loadRanges: async () => {},
        renderGrantList: () => {},
        renderRangeList: () => {},
        loadViewport: async () => {},
        trapFocus: () => () => {},
        setStatus: () => {},
    };
    installSharingPanels({
        state: { workbookId: '42', grants: [], ranges: [], snapshots: [] },
        root,
        api,
    });
    return { root, opener, api };
}

async function openPanel(api, opener, open) {
    opener.focus();
    await open();
    const panel = document.querySelector('.plexisum-panel');
    assert.ok(panel, 'panel mounted');
    const close = panel.querySelector('.plexisum-panel-close');
    assert.ok(close, 'close control exists');
    assert.equal(document.activeElement, close, 'focus moves to Close on open');
    return { panel, close };
}

for (const [name, open] of [
    ['range permissions', (api) => api.openRangePanel()],
    ['share workbook', (api) => api.openSharePanel()],
]) {
    test(`${name} panel returns focus to its opener on close`, async () => {
        const { root, opener, api } = setup();
        const { panel, close } = await openPanel(api, opener, () => open(api));
        close.click();
        assert.equal(root.contains(panel), false, 'panel detached on close');
        assert.equal(document.activeElement, opener, 'focus returned to the opener');
    });
}

test('a detached opener is never refocused when the panel closes', async () => {
    const { root, opener, api } = setup();
    const { panel, close } = await openPanel(api, opener, () => api.openRangePanel());
    root.removeChild(opener);
    close.click();
    assert.equal(root.contains(panel), false, 'panel detached on close');
    assert.notEqual(document.activeElement, opener, 'detached opener is not focused');
});

test('sharing panel close is idempotent', async () => {
    const { root, opener, api } = setup();
    const { panel, close } = await openPanel(api, opener, () => api.openSharePanel());
    close.click();
    close.click();
    assert.equal(root.contains(panel), false, 'panel stays detached');
    assert.equal(document.activeElement, opener, 'opener stays focused');
});
