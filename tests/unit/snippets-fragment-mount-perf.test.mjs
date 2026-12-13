// Perf regression for the saved-snippets manager list renderer in
// src/js/features/snippets.js.
//
// renderList() runs against the already-open manager dialog on every
// open/save/delete refresh and appended every row straight to the live
// #snippets-list -- O(rows) live-DOM insertions (each invalidating
// style/layout in the open dialog) -- even though each row was built
// detached. The channel topic-history and PlexiScribe history lists
// already mount via one DocumentFragment (c6ab1aaa, bf1efeec); this
// panel list was a remaining live mount.
//
// It now builds rows (and the empty state) into a detached
// DocumentFragment and mounts once per render. A 20-snippet refresh
// drops from 20 live list appends to zero live appends and a single
// fragment mount. Operation counts are the primary assertions
// (deterministic); all checks are scalar/attribute only -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
window.showToast = () => {};

const MODULE_URL = '../../src/js/features/snippets.js';
let instance = 0;

/** Import a fresh module instance so per-module state never leaks between tests. */
async function freshModule() {
    instance += 1;
    return import(`${MODULE_URL}?test=${instance}`);
}

function resetDom() {
    document.body.innerHTML = '';
    delete globalThis.PlexiAPI;
}

function makeSnippets(count = 20) {
    const list = [];
    for (let i = 0; i < count; i += 1) {
        list.push({ id: String(i + 1), name: `snippet ${i}`, content: `body ${i}` });
    }
    return list;
}

function stubApi(snippets) {
    globalThis.PlexiAPI = {
        listSnippets: async () => ({ snippets }),
    };
}

// Count element appends on the live list only; appends to the fragment
// and to detached rows are not list appends. happy-dom re-invokes
// appendChild per fragment child, so count only the outermost call.
// Text nodes are ignored: showSnippetsModal() sets the loading copy via
// list.textContent, which happy-dom implements as a text append -- that
// single loading node is not a per-row render append.
function countMounts(list) {
    const counts = { fragmentMounts: 0, liveAppends: 0 };
    const origAppend = list.appendChild.bind(list);
    let appending = false;
    list.appendChild = (node) => {
        if (appending) return origAppend(node);
        appending = true;
        try {
            if (node && node.nodeType === 11) counts.fragmentMounts += 1;
            else if (node && node.nodeType === 1) counts.liveAppends += 1;
            return origAppend(node);
        } finally { appending = false; }
    };
    return counts;
}

test('snippet rows mount via one fragment with zero live appends per refresh', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi(makeSnippets(20));

    // First open creates the modal/list so the live list can be instrumented.
    await mod.showSnippetsModal();
    const list = document.getElementById('snippets-list');
    assert.equal(list.querySelectorAll('.feature-list-item').length, 20);

    const counts = countMounts(list);
    // Re-opening refreshes the already-mounted dialog list in place.
    await mod.showSnippetsModal();

    assert.equal(counts.liveAppends, 0, 'no per-row appends to the live list');
    assert.equal(counts.fragmentMounts, 1, 'all rows mount in one fragment insertion');

    const rows = [...list.querySelectorAll('.feature-list-item')];
    assert.equal(rows.length, 20);
    assert.deepEqual(
        rows.map((r) => r.dataset.snippetId),
        makeSnippets(20).map((s) => s.id),
    );
    assert.equal(rows[0].querySelector('.feature-item-title').textContent, 'snippet 0');
    assert.equal(rows[19].querySelector('.feature-item-preview').textContent, 'body 19');
    assert.equal(rows[0].getAttribute('aria-label'), 'Snippet snippet 0');
});

test('empty snippet list also mounts through the fragment path', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi(makeSnippets(3));
    await mod.showSnippetsModal();

    const list = document.getElementById('snippets-list');
    const counts = countMounts(list);
    stubApi([]);
    await mod.showSnippetsModal();

    assert.equal(counts.liveAppends, 0);
    assert.equal(counts.fragmentMounts, 1, 'the empty state mounts via one fragment');
    assert.equal(list.querySelectorAll('.feature-list-item').length, 0);
    assert.equal(
        list.querySelector('.feature-empty').textContent,
        'No snippets yet. Save one from a message or with the form below.',
    );
});

test('renderer source keeps the fragment mount and drops live row appends', () => {
    const src = fs.readFileSync(
        new URL('../../src/js/features/snippets.js', import.meta.url),
        'utf8',
    );
    assert.equal(src.includes('const fragment = document.createDocumentFragment();'), true);
    assert.equal(src.includes('fragment.appendChild(row)'), true);
    assert.equal(src.includes('list.appendChild(row)'), false,
        'rows are no longer appended to the live list one by one');
});
