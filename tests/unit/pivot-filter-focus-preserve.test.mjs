// UX-163 regression: the PlexiSum pivot builder repaints its host with
// `innerHTML = ''` on every state change (add/remove field, aggregation edit).
// The filter-value text inputs inside that host were recreated, so a caret in
// one of them was lost on a state update while the surrounding selects were
// merely read. The host now captures the focused input and its selection and
// restores both on the rebuilt node via a stable `data-rebuild-key`.
//
// Plain stubs only: no happy-dom, no DOM-node deep-diff, scalar/attribute
// assertions (see scripts/run-node-test.mjs for why deep-diff is unsafe).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    captureRebuildFocus,
    restoreRebuildFocus,
    withRebuildFocus,
} from '../../src/js/ui/rebuild-focus.js';

const SRC_URL = new URL(
    '../../src/js/suite/apps/plexisum/workspace/panels-features.js',
    import.meta.url,
);

let activeDoc = null;

function stubInput({ key = null, value = 'hello world', start = 3, end = 7 } = {}) {
    const input = {
        tagName: 'INPUT',
        value,
        selectionStart: start,
        selectionEnd: end,
        key,
        focused: false,
        range: null,
        getAttribute(name) {
            return name === 'data-rebuild-key' ? this.key : null;
        },
        focus() {
            this.focused = true;
            if (activeDoc) activeDoc.activeElement = this;
        },
        setSelectionRange(a, b) {
            this.range = [a, b];
        },
    };
    return input;
}

function stubDoc(body) {
    activeDoc = { activeElement: null, body, documentElement: { tagName: 'HTML' } };
    return activeDoc;
}

function stubRoot(nodes) {
    return {
        querySelectorAll(selector) {
            assert.equal(selector, '[data-rebuild-key]');
            return nodes;
        },
    };
}

test('capture records the focused text control identity and selection', () => {
    const doc = stubDoc({ tagName: 'BODY' });
    const input = stubInput({ key: 'pivot-filter-value-filters-1' });
    input.focus(doc);
    const snap = captureRebuildFocus(doc);
    assert.equal(snap.key, 'pivot-filter-value-filters-1');
    assert.equal(snap.tagName, 'input');
    assert.equal(snap.start, 3);
    assert.equal(snap.end, 7);
    assert.equal(snap.value, 'hello world');
});

test('capture ignores body/documentElement and keyless controls', () => {
    const doc = stubDoc({ tagName: 'BODY' });
    doc.activeElement = doc.body;
    assert.equal(captureRebuildFocus(doc), null);
    doc.activeElement = doc.documentElement;
    assert.equal(captureRebuildFocus(doc), null);
    const keyless = stubInput({ key: null });
    keyless.focus(doc);
    const snap = captureRebuildFocus(doc);
    assert.equal(snap.key, null);
});

test('restore refocuses the rebuilt node with its original caret', () => {
    const doc = stubDoc({ tagName: 'BODY' });
    const before = stubInput({ key: 'pivot-filter-value-filters-1' });
    before.focus(doc);
    const snap = captureRebuildFocus(doc);

    // Simulate the innerHTML rebuild: the old node is detached and focus
    // falls to <body>, while a new node with the same key is mounted.
    doc.activeElement = doc.body;
    const after = stubInput({ key: 'pivot-filter-value-filters-1' });
    const restored = restoreRebuildFocus(snap, doc, stubRoot([after]));

    assert.equal(restored, true);
    assert.equal(doc.activeElement === after, true, 'focus lands on the live rebuilt input');
    assert.equal(after.focused, true);
    assert.equal(after.range[0], 3, 'selectionStart restored');
    assert.equal(after.range[1], 7, 'selectionEnd restored');
});

test('restore clamps a stale caret to a shorter rebuilt value', () => {
    const doc = stubDoc({ tagName: 'BODY' });
    const before = stubInput({ key: 'k', value: 'longer than five', start: 12, end: 16 });
    before.focus(doc);
    const snap = captureRebuildFocus(doc);
    doc.activeElement = doc.body;
    const after = stubInput({ key: 'k', value: 'abcde', start: 0, end: 0 });
    assert.equal(restoreRebuildFocus(snap, doc, stubRoot([after])), true);
    assert.equal(after.range[0], 5);
    assert.equal(after.range[1], 5);
});

test('restore is a no-op without a key or a matching node', () => {
    const doc = stubDoc({ tagName: 'BODY' });
    const before = stubInput({ key: 'old-key' });
    before.focus(doc);
    const snap = captureRebuildFocus(doc);
    const other = stubInput({ key: 'another-key' });
    assert.equal(restoreRebuildFocus(snap, doc, stubRoot([other])), false);
    assert.equal(doc.activeElement === before, true, 'unrelated node never steals focus');
    assert.equal(restoreRebuildFocus(null, doc, stubRoot([other])), false);
    assert.equal(restoreRebuildFocus(snap, doc, null), false);
});

test('withRebuildFocus restores focus after the rebuild callback', () => {
    const doc = stubDoc({ tagName: 'BODY' });
    const before = stubInput({ key: 'k' });
    before.focus(doc);
    const after = stubInput({ key: 'k' });
    const root = stubRoot([after]);
    const result = withRebuildFocus(root, () => {
        doc.activeElement = doc.body; // innerHTML rebuild detached the input
        return 'rebuilt';
    }, doc);
    assert.equal(result, 'rebuilt');
    assert.equal(doc.activeElement === after, true);
    assert.equal(after.range[0], 3);
    assert.equal(after.range[1], 7);
});

test('pivot builder wires capture, stable key and restore into render()', () => {
    const src = readFileSync(SRC_URL, 'utf8');
    const start = src.indexOf('const render = () => {', src.indexOf('function openPivotPanel('));
    assert.ok(start >= 0, 'openPivotPanel render() must be present');
    const end = src.indexOf('const renderPreview = () => {', start);
    assert.ok(end > start, 'render() body must be bounded by renderPreview');
    const body = src.slice(start, end);
    assert.ok(body.includes('captureRebuildFocus(document)'), 'capture before innerHTML rebuild');
    assert.ok(body.includes("builder.innerHTML = ''"), 'the rebuilt host is unchanged');
    assert.ok(body.includes('data-rebuild-key'), 'filter input carries a stable identity');
    assert.ok(body.includes('restoreRebuildFocus(focusState, document, builder)'),
        'restore runs on the freshly built nodes');
    assert.ok(body.indexOf('captureRebuildFocus(document)') < body.indexOf("builder.innerHTML = ''"),
        'capture must precede the rebuild');
    assert.ok(body.indexOf('restoreRebuildFocus(focusState, document, builder)') > body.indexOf("builder.innerHTML = ''"),
        'restore must follow the rebuild');
});
