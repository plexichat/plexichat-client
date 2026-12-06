// A11y regression: renderOfflineQueue() mounts the panel as a persistent
// aria-live="polite" region and refresh() is driven by the 15s poll tick and
// every connection transition. The status/count copy was written with bare
// textContent assignments on each refresh, so screen readers re-announced the
// same "Connected"/"N operations queued" text on every heartbeat. Only changed
// copy may be written.
//
// Plain DOM stubs + scalar write counters only: no happy-dom objects are
// deep-diffed (that OOMs the capped node --test workers in this repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./extensionless-imports.mjs', import.meta.url));

function makeNode(tag) {
    const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        textContent: '',
        disabled: false,
        dataset: {},
        children: [],
        attrs: Object.create(null),
        listeners: Object.create(null),
        get childElementCount() { return node.children.length; },
        setAttribute(name, value) { node.attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(node.attrs, name)
                ? node.attrs[name] : null;
        },
        appendChild(child) { node.children.push(child); return child; },
        append(...kids) { for (const kid of kids) node.children.push(kid); },
        addEventListener(type, fn) {
            (node.listeners[type] || (node.listeners[type] = [])).push(fn);
        },
        remove() {},
        contains() { return false; },
    };
    node.classList = {
        add(c) {
            const parts = String(node.className).split(/\s+/).filter(Boolean);
            if (!parts.includes(c)) parts.push(c);
            node.className = parts.join(' ');
        },
        remove(c) {
            node.className = String(node.className).split(/\s+/)
                .filter(Boolean).filter((p) => p !== c).join(' ');
        },
        contains(c) { return String(node.className).split(/\s+/).includes(c); },
    };
    return node;
}

/** Replace textContent with a scalar write counter that still stores the value. */
function trackWrites(node) {
    const rec = { value: node.textContent, writes: 0 };
    Object.defineProperty(node, 'textContent', {
        configurable: true,
        get() { return rec.value; },
        set(value) { rec.writes += 1; rec.value = String(value); },
    });
    return rec;
}

function installStubDocument() {
    const created = [];
    globalThis.window = {
        // A stub hub keeps sum-realtime.js from building its own singleton at
        // import time; none of that is exercised by renderOfflineQueue().
        SumRealtime: { subscribe() {}, unsubscribe() {} },
        addEventListener() {},
        removeEventListener() {},
        setInterval() { return 0; },
        clearInterval() {},
    };
    globalThis.document = {
        createElement(tag) {
            const node = makeNode(tag);
            created.push(node);
            return node;
        },
        body: makeNode('body'),
        addEventListener() {},
        removeEventListener() {},
    };
    const storage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.localStorage = storage;
    globalThis.sessionStorage = storage;
    Object.defineProperty(globalThis, 'navigator', {
        value: { onLine: true }, configurable: true,
    });
    globalThis.fetch = async () => ({ ok: false, status: 0, json: async () => ({}) });
    return created;
}

// sum-realtime.js reads `window` at module-evaluation time, so install the
// stubs before importing the module under test.
installStubDocument();
const { renderOfflineQueue } = await import(
    '../../src/js/suite/apps/plexisum/workspace/realtime.js'
);

function byClass(created, name) {
    return created.find((node) => node.className.split(/\s+/).includes(name));
}

function harness() {
    const created = installStubDocument();
    let entries = [{
        id: 'op-1', type: 'set_cell', status: 'queued', attempts: 0, lastError: '',
    }];
    const queue = { list: () => entries };
    const panel = renderOfflineQueue({
        queue, onRetryAll() {}, onRetryOne() {}, onReconnect() {},
    });
    const status = byClass(created, 'poff-status');
    const count = byClass(created, 'poff-count');
    assert.ok(status && count, 'status and count spans are mounted');
    return {
        panel,
        statusWrites: trackWrites(status),
        countWrites: trackWrites(count),
        setEntries(next) { entries = next; },
    };
}

test('the offline panel is a persistent polite live region', () => {
    const h = harness();
    assert.equal(h.panel.getAttribute('role'), 'status');
    assert.equal(h.panel.getAttribute('aria-live'), 'polite');
});

test('identical poll ticks do not rewrite status or count copy', () => {
    const h = harness();
    assert.equal(h.statusWrites.writes, 0, 'no writes tracked before first refresh');
    assert.equal(h.countWrites.writes, 0, 'no writes tracked before first refresh');

    // The 15s poll and unchanged connection transitions are the heartbeat.
    h.panel.refresh();
    h.panel.refresh();
    h.panel.refresh();
    assert.equal(h.statusWrites.writes, 0, 'unchanged status text is not re-announced');
    assert.equal(h.countWrites.writes, 0, 'unchanged count text is not re-announced');

    h.panel.setConnection('online');
    h.panel.refresh();
    h.panel.setConnection('online');
    assert.equal(h.statusWrites.writes, 1, 'one write for the real text change only');
    assert.equal(h.statusWrites.value, 'Connected');
});

test('a changed connection writes status copy exactly once', () => {
    const h = harness();
    h.panel.setConnection('reconnecting');
    assert.equal(h.statusWrites.writes, 1);
    assert.equal(h.statusWrites.value, 'Reconnecting…');

    h.panel.refresh(); // unchanged after the transition
    assert.equal(h.statusWrites.writes, 1, 'repeat poll writes nothing');

    h.panel.setConnection('online');
    assert.equal(h.statusWrites.writes, 2);
    assert.equal(h.statusWrites.value, 'Connected');
});

test('a changed pending count writes count copy exactly once', () => {
    const h = harness();
    h.setEntries([
        { id: 'op-1', type: 'set_cell', status: 'queued', attempts: 0, lastError: '' },
        { id: 'op-2', type: 'sum_op', status: 'queued', attempts: 0, lastError: '' },
    ]);
    h.panel.refresh();
    assert.equal(h.countWrites.writes, 1);
    assert.equal(h.countWrites.value, '2 operations queued');

    h.panel.refresh(); // same pending set
    assert.equal(h.countWrites.writes, 1, 'repeat poll writes nothing');

    h.setEntries([]);
    h.panel.refresh();
    assert.equal(h.countWrites.writes, 2);
    assert.equal(h.countWrites.value, '0 operations queued');
});
