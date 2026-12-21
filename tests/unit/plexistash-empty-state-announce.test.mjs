// A11y (WCAG 4.1.3 Status Messages): a PlexiStash empty state is the
// announcement for "this surface has nothing to show". Three things make that
// announcement unreliable or repeated:
//   1. the Stash home mounts the placeholder inside the items role=listbox,
//      which may only own options/groups -- AT can drop the status region (and
//      the CTA button) from the accessibility tree;
//   2. the retained launcher status region is rewritten with identical copy on
//      every re-render, and assigning identical text still replaces the live
//      region's text node, so the same result is re-announced;
//   3. the no-versions panel is a status region AND the sibling versions
//      status mirrors "No versions yet", so one empty history is spoken twice.
// Assertions are scalar/attribute and node-identity checks only -- no
// happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://app.example/suite' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};
// Node ships its own Event classes; happy-dom's EventTarget only accepts the
// window's own constructors, so dashboard/custom-event dispatch needs these.
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
win.renderSpinner = () => document.createElement('span');
win.showToast = () => {};

globalThis.fetch = async (url) => {
    const target = String(url);
    const body = target.includes('/collections')
        ? { collections: [] }
        : { items: [], total: 0 };
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
};

document.body.innerHTML =
    '<input id="plexisuite-search" type="search">' +
    '<div id="plexisuite-recent-grid"></div>' +
    '<div id="plexisuite-recent-status"></div>';

const { state } = await import('../../src/js/suite/launcher/state.js');
const { renderDomainItems } = await import('../../src/js/suite/launcher/domain-items.js');
const { setFilters } = await import('../../src/js/suite/launcher/filter-bar.js');
const { setStatus } = await import('../../src/js/suite/launcher/ui.js');
const { STASH_EMPTY_STATES, renderStashEmptyState } = await import(
    '../../src/js/suite/apps/plexistash/empty-states.js'
);
const { mountStashWorkspace } = await import('../../src/js/suite/apps/plexistash/workspace.js');

const grid = () => document.getElementById('plexisuite-recent-grid');

function resetHome() {
    setFilters('plexistash', {});
    state.stashFilter = { scope: '', pinned: false, collectionId: null, serverId: '' };
    document.getElementById('plexisuite-search').value = '';
    grid().innerHTML = '';
}

async function waitFor(read, timeout = 1000) {
    const started = Date.now();
    for (;;) {
        const value = read();
        if (value) return value;
        if (Date.now() - started > timeout) return null;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

test('every empty-state variant is a polite status region', () => {
    for (const variant of Object.keys(STASH_EMPTY_STATES)) {
        const node = renderStashEmptyState({ variant });
        assert.equal(node.getAttribute('role'), 'status', `${variant} is a status region`);
        assert.notEqual(node.getAttribute('aria-live'), 'assertive', `${variant} is not an assertive alert`);
        assert.equal(node.getAttribute('aria-hidden'), null, `${variant} stays in the accessibility tree`);
    }
});

test('the Stash home placeholder is not owned by the items listbox', () => {
    resetHome();
    renderDomainItems('plexistash', []);
    const panel = grid().querySelector('.plexistash-empty');
    assert.ok(panel, 'an empty vault renders the placeholder');
    assert.equal(
        panel.closest('[role="listbox"]') === null,
        true,
        'a listbox may only own options/groups; the status region and its CTA must not be trapped in it',
    );
});

test('an identical status repaint does not rewrite the live region', () => {
    const attrs = new Map();
    let text = '';
    let writes = 0;
    const region = {
        get textContent() { return text; },
        set textContent(value) { text = String(value); writes += 1; },
        setAttribute(name, value) { attrs.set(name, String(value)); },
        getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
    };

    setStatus(region, '0 items');
    assert.equal(writes, 1, 'the first status paints once');
    setStatus(region, '0 items');
    assert.equal(writes, 1, 'identical copy is not re-announced');
    assert.equal(region.getAttribute('role'), 'status');

    setStatus(region, 'No matching items (0 total)');
    assert.equal(writes, 2, 'a real change still paints');

    setStatus(region, 'No matching items (0 total)', 'alert');
    assert.equal(writes, 2, 'an escalation updates the role without repainting the text');
    assert.equal(region.getAttribute('role'), 'alert');
});

test('the no-versions placeholder is the only announcer of an empty history', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    try {
        mountStashWorkspace(host, { id: '7', title: 'Report.txt', item_type: 'file' }, { onBack() {} });
        const panel = await waitFor(() => host.querySelector('.plexistash-versions .plexistash-empty'));
        assert.ok(panel, 'an empty history renders the placeholder');
        assert.equal(panel.getAttribute('role'), 'status');
        assert.equal(
            host.querySelector('.plexistash-versions-status').textContent,
            '',
            'the retained versions status must not mirror the panel message',
        );
    } finally {
        host.remove();
    }
});
