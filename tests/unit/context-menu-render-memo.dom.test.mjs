// Regression / optimization: ContextMenu.show() used to tear down and rebuild
// every row DOM node on every open, even when the menu definition was
// byte-identical (the reaction hover list, the avatar status menu, repeated
// right-clicks on the same message kind). Rows are now memoized by a JSON key
// of their *renderable* fields, so an identical re-open reuses the same nodes.
//
// Correctness guards:
//  - handlers are excluded from the key and resolved from the LATEST items,
//    so reused DOM can never dispatch a stale / cross-user handler;
//  - the cache is bound to one container element (bounded state: one key);
//  - escaping (DOM APIs + textContent + sanitizeIconClasses) is unchanged.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');

function mountMenu() {
    document.body.innerHTML = `
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const el = document.getElementById('context-menu');
    Object.defineProperty(el, 'offsetWidth', { value: 220, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: 200, configurable: true });
    ContextMenu.element = el;
    ContextMenu._isOpen = false;
    return el.querySelector('.context-menu-items');
}

// Fresh arrays + fresh handler closures on every call: only the renderable
// fields are identical. That is exactly the memoization case.
function sampleItems(tag = 'A') {
    return [
        { label: `Reply ${tag}`, action: 'reply', icon: 'arrow-square-up-right', handler() {} },
        { separator: true },
        { label: 'Copy Text', action: 'copy', icon: 'copy', handler() {} },
        { label: 'Delete', action: 'delete', danger: true, icon: 'trash', handler() {} },
    ];
}

// Count real DOM element allocations done by show().
function countCreates(fn) {
    const original = document.createElement;
    const bound = original.bind(document);
    let count = 0;
    document.createElement = (...args) => {
        count += 1;
        return bound(...args);
    };
    try {
        fn();
    } finally {
        document.createElement = original;
    }
    return count;
}

test('an identical re-open reuses the rendered rows instead of rebuilding', (t) => {
    const container = mountMenu();
    const first = countCreates(() => ContextMenu.show(20, 20, sampleItems()));
    const firstRow = container.firstElementChild;

    const second = countCreates(() => ContextMenu.show(60, 40, sampleItems()));
    const sameRow = container.firstElementChild;

    t.diagnostic(`createElement: first render=${first}, identical re-open=${second}`);
    assert.ok(first > 0, 'the first show built DOM nodes');
    assert.ok(second === 0, 'an identical re-open must not allocate any DOM nodes');
    assert.strictEqual(sameRow, firstRow, 'the exact same row nodes are reused');
    assert.ok(firstRow.isConnected, 'reused rows stay attached to the document');
});

test('N identical opens cost exactly one render', (t) => {
    const container = mountMenu();
    const single = countCreates(() => ContextMenu.show(0, 0, sampleItems()));

    mountMenu();
    const total = countCreates(() => {
        for (let i = 0; i < 25; i += 1) ContextMenu.show(i, i, sampleItems());
    });
    t.diagnostic(`createElement: 25 identical opens=${total}, single render=${single}`);

    assert.ok(single > 0, 'a single show builds rows');
    assert.strictEqual(total, single, '25 identical opens build the menu only once');
    assert.ok(mountRows(container) > 0, 'rows are still present after the re-opens');
});

function mountRows(container) {
    return container.querySelectorAll('.context-menu-item').length;
}

test('a changed menu definition still rebuilds the rows', (t) => {
    const container = mountMenu();
    ContextMenu.show(20, 20, sampleItems('A'));
    const beforeRow = container.firstElementChild;

    const changed = countCreates(() => ContextMenu.show(20, 20, sampleItems('B')));
    t.diagnostic(`createElement: changed menu=${changed}`);

    assert.ok(changed > 0, 'a different key must rebuild DOM');
    assert.notStrictEqual(container.firstElementChild, beforeRow, 'old rows were replaced');
    const label = container.querySelector('.context-menu-label');
    assert.ok(label, 'a label row exists');
    assert.ok(label.textContent.includes('B'), 'the new definition is rendered');
});

test('reused rows dispatch the newest handler (no stale / cross-user state)', () => {
    const container = mountMenu();
    const calls = [];
    const a = [{ label: 'Delete', action: 'delete', handler: () => calls.push('A') }];
    const b = [{ label: 'Delete', action: 'delete', handler: () => calls.push('B') }];

    ContextMenu.show(10, 10, a);
    // Identical renderable fields -> cache hit, but a different handler.
    ContextMenu.show(10, 10, b);
    const row = container.querySelector('.context-menu-item');
    row.click();

    assert.deepEqual(calls, ['B'], 'click resolves against current items, not the cached ones');
});

test('the render cache does not leak across menu containers', () => {
    const firstContainer = mountMenu();
    ContextMenu.show(10, 10, sampleItems());
    const oldRow = firstContainer.firstElementChild;

    const secondContainer = mountMenu(); // brand-new container element
    const created = countCreates(() => ContextMenu.show(10, 10, sampleItems()));

    assert.ok(created > 0, 'a new container forces a fresh render');
    assert.notStrictEqual(secondContainer.firstElementChild, oldRow, 'detached rows are not reused');
});

test('reused rows keep literal-text escaping of hostile labels and icons', () => {
    const container = mountMenu();
    const hostile = '<img src=x onerror="window.__pwned=1">';
    const icon = 'bad x" onmouseover="window.__pwned=2';
    const make = () => [{ label: hostile, action: 'x', icon, handler() {} }];

    ContextMenu.show(10, 10, make());
    ContextMenu.show(10, 10, make()); // exercise the cache-hit path

    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.strictEqual(container.querySelector('img'), null, 'no element injected from the label');
    assert.strictEqual(container.querySelectorAll('[onmouseover]').length, 0, 'no event-handler attrs');
    const label = container.querySelector('.context-menu-label');
    assert.ok(label);
    assert.strictEqual(label.textContent, hostile, 'hostile label stays literal text');
    assert.strictEqual(label.children.length, 0);
    const iconEl = container.querySelector('i.ph');
    assert.ok(iconEl);
    assert.doesNotMatch(iconEl.className, /onmouseover|onerror/);
    assert.match(iconEl.className, /ph-bad/);
});
