// Perf regression for the PlexiScribe document-map sync pass.
//
// syncOutline() runs on every caret move / scroll in the editor. For each
// heading it issued its own full-subtree
// `editor.querySelector('[id="..."]')` (with an interpolated id), so a
// long document turned one scroll event into N DOM scans. The pass now builds
// one id -> element index from the CURRENT editor DOM per event and resolves
// each heading with an O(1) Map lookup. Raw id text is used as the key, so no
// server/document-derived id is interpolated into a selector, and the first
// match wins on duplicate ids (the old querySelector's document-order result).
// Nothing is cached at module scope, so swapping the editor/document cannot
// leave a stale heading node in the lookup.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
// Force the "nearest heading by scroll position" branch of syncOutline.
window.getSelection = () => null;

const outline = await import('../../src/js/plexiscribe/outline.js');

const PANEL_ID = 'plexiscribe-outline-panel';
const N = 30;

function setupDoc(count = N) {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'plexiscribe-page-container';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    const parts = [];
    for (let i = 0; i < count; i++) parts.push(`<h2>Heading ${i}</h2><p>body ${i}</p>`);
    editor.innerHTML = parts.join('');
    container.appendChild(editor);
    document.body.appendChild(container);

    // renderOutline assigns stable ids, mounts the panel and records the
    // module's `headings` array. Its own setActive(0, false) does no lookup.
    outline.renderOutline();

    // Deterministic geometry: heading i sits at i*100px.
    editor.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h, i) => {
        Object.defineProperty(h, 'offsetTop', { value: i * 100, configurable: true });
    });
    return {
        editor,
        container,
        panel: document.getElementById(PANEL_ID),
    };
}

/** Count the per-heading `[id=...]` queries issued on `editor` by `fn`. */
function countHeadingQueries(editor, fn) {
    const real = editor.querySelector.bind(editor);
    let calls = 0;
    editor.querySelector = (selector) => {
        if (String(selector).includes('[id=')) calls += 1;
        return real(selector);
    };
    try {
        fn();
    } finally {
        editor.querySelector = real;
    }
    return calls;
}

test('syncOutline resolves every heading through at most one per-item DOM lookup', () => {
    const { editor, container, panel } = setupDoc(N);
    container.scrollTop = 1550; // heading 15 is the last one above 1550+32

    const queries = countHeadingQueries(editor, () => outline.syncOutline());

    // Before the fix this was one full-subtree editor.querySelector per
    // heading (N lookups) for a single scroll/caret event.
    assert.ok(
        queries <= 1,
        `expected at most one per-heading query for ${N} headings, got ${queries}`,
    );

    // The optimization must not change which heading wins.
    const rows = panel.querySelectorAll('.plexiscribe-toc-row');
    assert.equal(rows.length, N);
    assert.equal(rows[15].getAttribute('aria-current'), 'location');
    assert.equal(rows[15].classList.contains('active'), true);
    assert.equal(rows[14].hasAttribute('aria-current'), false);
});

test('syncOutline rebuilds its index from the live DOM, so a document swap cannot use stale nodes', () => {
    const { editor, container, panel } = setupDoc(3);
    container.scrollTop = 250;
    outline.syncOutline();
    let rows = panel.querySelectorAll('.plexiscribe-toc-row');
    assert.equal(rows[2].getAttribute('aria-current'), 'location');

    // Swap the whole editor for a new one with the SAME heading ids but
    // different geometry. A module-cached index would keep pointing at the
    // detached old nodes; a per-event index must follow the live DOM.
    const fresh = document.createElement('div');
    fresh.className = 'plexiscribe-editor';
    fresh.innerHTML = '<h2>Heading 0</h2><h2>Heading 1</h2><h2>Heading 2</h2>';
    editor.replaceWith(fresh);
    fresh.querySelectorAll('h2').forEach((h, i) => {
        Object.defineProperty(h, 'offsetTop', {
            value: i === 0 ? 10 : 1000,
            configurable: true,
        });
    });
    container.scrollTop = 250;

    const queries = countHeadingQueries(fresh, () => outline.syncOutline());
    assert.ok(queries <= 1, `expected at most one per-heading query after the swap, got ${queries}`);
    rows = panel.querySelectorAll('.plexiscribe-toc-row');
    assert.equal(rows[0].getAttribute('aria-current'), 'location');
    assert.equal(rows[2].hasAttribute('aria-current'), false);
});
