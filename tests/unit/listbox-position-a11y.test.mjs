// Regression: windowed / capped listboxes mounted only a slice of options but
// never exposed aria-setsize (full count) or aria-posinset (1-based absolute
// position). Assistive tech therefore announced a truncated set and a wrong
// position after scrolling or filtering. All assertions are scalar/attribute
// checks; no DOM deep-diff (see scripts/run-node-test.mjs for why).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const SRC = new URL('../../src/js/', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, SRC), 'utf8');

function freshDom() {
    const window = new Window({ url: 'https://plexichat.example' });
    globalThis.window = window;
    globalThis.document = window.document;
    return window;
}

await import('../../src/js/ui/bounded-list.js');
const { mountVirtualList } = await import('../../src/js/suite/launcher/virtual-grid.js');
const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');
const { createCommandPalette } = await import('../../src/js/ui/command-palette.js');

test('bounded-list windowed options carry full size and absolute position, refreshed on scroll', () => {
    const window = freshDom();
    const BoundedList = globalThis.BoundedList;
    assert.ok(BoundedList, 'bounded-list module installed');
    const container = window.document.createElement('div');
    window.document.body.appendChild(container);
    const items = Array.from({ length: 60 }, (_, i) => ({ id: String(i), label: 'item ' + i }));
    const info = BoundedList.render(container, items, {
        maxMounted: 6, estimate: 10, buffer: 0, fallbackViewportHeight: 40,
        createItem: (item) => {
            const node = window.document.createElement('div');
            node.setAttribute('role', 'option');
            node.textContent = item.label;
            return node;
        },
    });
    assert.equal(info.windowed, true, 'list is windowed');
    const rows = [...container.querySelectorAll('[role="option"]')];
    assert.ok(rows.length > 0 && rows.length < items.length, 'only a window is mounted');
    rows.forEach((row, i) => {
        assert.equal(row.getAttribute('aria-setsize'), String(items.length));
        assert.equal(row.getAttribute('aria-posinset'), String(info.startIndex + i + 1));
    });
    container.scrollTop = 300;
    const updated = BoundedList.update(container);
    assert.equal(updated.changed, true, 'scroll swapped the window');
    const rows2 = [...container.querySelectorAll('[role="option"]')];
    assert.equal(rows2[0].getAttribute('aria-posinset'), String(updated.startIndex + 1));
    rows2.forEach((row) => assert.equal(row.getAttribute('aria-setsize'), String(items.length)));
    BoundedList.dispose(container);
});

test('virtual-grid windowed options carry full size and refreshed position', () => {
    freshDom();
    const viewport = document.createElement('div');
    document.body.appendChild(viewport);
    let scroll = 0;
    const items = Array.from({ length: 80 }, (_, i) => ({ id: i }));
    const list = mountVirtualList(viewport, items, (item) => {
        const node = document.createElement('div');
        node.setAttribute('role', 'option');
        node.textContent = String(item.id);
        return node;
    }, { viewportHeight: 40, rowHeight: 10, overscan: 0, maxNodes: 5, getScrollTop: () => scroll });
    const rows = [...viewport.querySelectorAll('[role="option"]')];
    assert.ok(rows.length > 0 && rows.length < items.length, 'only a window is mounted');
    rows.forEach((row, i) => {
        assert.equal(row.getAttribute('aria-setsize'), String(items.length));
        assert.equal(row.getAttribute('aria-posinset'), String(list.window.startIndex + i + 1));
    });
    scroll = 200;
    list.refresh();
    const rows2 = [...viewport.querySelectorAll('[role="option"]')];
    assert.equal(rows2[0].getAttribute('aria-posinset'), String(list.window.startIndex + 1));
    assert.notEqual(rows2[0].getAttribute('aria-posinset'), '1', 'position follows scroll');
    rows2.forEach((row) => assert.equal(row.getAttribute('aria-setsize'), String(items.length)));
    list.destroy();
});

test('quick-open options announce the full match count and update on filter', () => {
    freshDom();
    const files = Array.from({ length: 60 }, (_, i) => ({ id: 'f' + i, name: 'alpha-' + i }));
    const palette = createQuickOpenPalette({
        MODAL_ID: 'plexiscript-modal',
        state: { files, recentFiles: [] },
        $: (id) => document.getElementById(id),
        switchActiveFile: () => {},
    });
    palette.open();
    const rows = [...document.querySelectorAll('.plexiscript-quick-open-row')];
    assert.equal(rows.length, 50, 'display list is capped');
    assert.equal(rows[0].getAttribute('aria-setsize'), '60', 'full match set is announced');
    rows.forEach((row, i) => assert.equal(row.getAttribute('aria-posinset'), String(i + 1)));
    palette.render('alpha-59');
    const few = [...document.querySelectorAll('.plexiscript-quick-open-row')];
    assert.equal(few.length, 1);
    assert.equal(few[0].getAttribute('aria-setsize'), '1', 'set size tracks the new query');
    assert.equal(few[0].getAttribute('aria-posinset'), '1');
    palette.close();
});

test('command-palette options announce full count when maxResults truncates', () => {
    freshDom();
    const commands = Array.from({ length: 60 }, (_, i) => ({
        id: 'c' + i, label: 'Command ' + i, onSelect() {},
    }));
    const palette = createCommandPalette({ commands, maxResults: 50 });
    palette.open();
    const options = [...document.querySelectorAll('.pcx-command-option')];
    assert.equal(options.length, 50, 'result list is capped');
    assert.equal(options[0].getAttribute('aria-setsize'), '60');
    const positions = options.map((o) => Number(o.getAttribute('aria-posinset'))).sort((a, b) => a - b);
    assert.deepEqual(positions, Array.from({ length: 50 }, (_, i) => i + 1));
    const input = document.querySelector('.pcx-command-search');
    assert.ok(input.getAttribute('aria-activedescendant'), 'active descendant still points at an option');
    palette.close();
});

test('capped autocomplete/picker surfaces expose set-position on their options', () => {
    const surfaces = [
        'mentions.js',
        'app/listeners-composer.js',
        'plexiscript/quick-open-palette.js',
        'ui/command-palette.js',
        'suite/apps/plexisum/workspace/editing.js',
        'suite/apps/plexistash/workspace.js',
        'suite/launcher/domain-items.js',
        'ui/bounded-list.js',
        'suite/launcher/virtual-grid.js',
    ];
    for (const rel of surfaces) {
        const src = read(rel);
        assert.match(src, /aria-setsize/, rel + ' sets aria-setsize');
        assert.match(src, /aria-posinset/, rel + ' sets aria-posinset');
    }
});
