// Regression: MessageVirtualList.computeWindow had no ceiling on the rendered
// slice. When the flex chain around `.messages-container` has no definite
// height, clientHeight grows to the channel's full scroll height, so the
// window mounted every message (10,000 of 10,000 rows in the repro) instead of
// a bounded slice. The spacers already preserve the full scroll footprint, so
// capping the mounted rows is lossless. Assertions are boolean by design:
// mounted-node counts are deterministic and compared, never wall-clock time.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/modules/messages/message-virtual-list.js');
const VirtualList = window.MessageVirtualList;
assert.ok(VirtualList, 'MessageVirtualList is installed');

const ESTIMATE = 80;
const BUFFER = 20;
const TOTAL = 10000;
// A container whose height resolves to its content reports the full footprint.
const TALL = 800000;

function makeMessages(count) {
    return Array.from({ length: count }, (_, i) => ({ id: `m-${i}`, content: `msg ${i}` }));
}

function createRow(message) {
    const el = document.createElement('div');
    el.className = 'message';
    el.dataset.messageId = message.id;
    return el;
}

/** Render into a detached list and return the mounted nodes. */
function mount(clientHeight, scrollTop = 0, options = {}) {
    const list = document.createElement('div');
    VirtualList.renderWindow(
        list,
        makeMessages(TOTAL),
        createRow,
        { scrollTop, clientHeight },
        { estimate: ESTIMATE, buffer: BUFFER, ...options },
    );
    return { list, rows: list.querySelectorAll('.message') };
}

test('tall viewport no longer mounts the whole channel', () => {
    const original = VirtualList.MAX_MOUNTED_ROWS;
    let before;
    try {
        // Reproduce the pre-fix behaviour deterministically by lifting the cap.
        VirtualList.MAX_MOUNTED_ROWS = Infinity;
        before = mount(TALL).rows.length;
    } finally {
        VirtualList.MAX_MOUNTED_ROWS = original;
    }
    const after = mount(TALL);
    const afterCount = after.rows.length;

    assert.ok(before === TOTAL, `before: uncapped window mounted all ${TOTAL} rows (got ${before})`);
    assert.ok(afterCount <= VirtualList.MAX_MOUNTED_ROWS,
        `after: mounted rows capped at ${VirtualList.MAX_MOUNTED_ROWS} (got ${afterCount})`);
    assert.ok(afterCount < before * 0.05, 'after mounts strictly fewer than 5% of the old nodes');
    assert.ok(after.list.querySelector('.virtual-spacer-top'), 'top spacer still present');
    assert.ok(after.list.querySelector('.virtual-spacer-bottom'), 'bottom spacer still present');
});

test('computeWindow caps the slice and keeps scroll-height accounting intact', () => {
    const capped = VirtualList.computeWindow(
        TOTAL, { scrollTop: TALL / 2, clientHeight: TALL },
        { estimate: ESTIMATE, buffer: BUFFER },
    );
    assert.ok(capped.renderCount <= VirtualList.MAX_MOUNTED_ROWS, 'renderCount is capped');
    assert.ok(capped.endIndex - capped.startIndex === capped.renderCount, 'slice matches renderCount');
    assert.ok(capped.padTop === capped.startIndex * ESTIMATE, 'top pad matches start index');
    assert.ok(capped.padBottom === (TOTAL - capped.endIndex) * ESTIMATE,
        'bottom pad accounts for the now off-screen rows');
    assert.ok(capped.padTop + capped.renderCount * ESTIMATE + capped.padBottom === TOTAL * ESTIMATE,
        'spacers plus rows still cover the whole list height');

    const deep = VirtualList.computeWindow(
        TOTAL, { scrollTop: TOTAL * ESTIMATE, clientHeight: TALL },
        { estimate: ESTIMATE, buffer: BUFFER },
    );
    assert.ok(deep.renderCount <= VirtualList.MAX_MOUNTED_ROWS, 'deep scroll stays capped');
    assert.ok(deep.endIndex <= TOTAL && deep.startIndex >= 0, 'slice never leaves the list');
    assert.ok(deep.padBottom >= 0 && deep.padTop >= 0, 'pads are never negative');
});

test('normal viewports unchanged, cap configurable, keys stay unique and ordered', () => {
    const small = VirtualList.computeWindow(
        500, { scrollTop: 3200, clientHeight: 600 }, { estimate: 80, buffer: 20 },
    );
    assert.ok(small.startIndex === 20 && small.endIndex === 68 && small.renderCount === 48,
        'ordinary viewport window is unchanged');

    const custom = VirtualList.computeWindow(
        TOTAL, { scrollTop: 0, clientHeight: TALL },
        { estimate: ESTIMATE, buffer: BUFFER, maxMounted: 25 },
    );
    assert.ok(custom.renderCount === 25, 'maxMounted option is honoured');

    const { rows } = mount(TALL);
    const ids = [...rows].map((row) => row.dataset.messageId);
    assert.equal(ids.length, VirtualList.MAX_MOUNTED_ROWS,
        'tall viewport mounts exactly the capped row count, so the every() checks below cannot pass vacuously on an empty slice');
    assert.ok(new Set(ids).size === ids.length, 'no message is mounted twice');
    assert.ok(ids.every((id) => /^m-\d+$/.test(id)), 'keys are the caller-provided message ids');
    const indices = ids.map((id) => Number(id.slice(2)));
    assert.ok(indices.every((value, i) => i === 0 || value === indices[i - 1] + 1),
        'mounted rows are a contiguous, ordered slice');
});
