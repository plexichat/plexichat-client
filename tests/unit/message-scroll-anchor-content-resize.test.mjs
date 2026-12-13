// Scroll anchoring when message content changes height under the reader.
//
// A late-loading attachment image, a resolved embed or a font swap grows the
// message list after the fact. Nothing in the client remembered which row the
// reader was looking at, so in engines without native scroll anchoring (and
// whenever a repaint replaced the anchored row) the viewport was pushed down
// by the growth -- and a late attachment above the unread divider moved it
// out of view. The scroller now tracks one visible row: on every scroll frame
// it stores that row's offset, and when the list resizes it restores the same
// row/offset pair (re-finding the row by message id if a repaint replaced it).
// A reader who was pinned to the bottom stays pinned instead.
//
// Plain-object DOM stubs, scalar assertions only: no happy-dom, no DOM diff.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};

const observers = [];
globalThis.ResizeObserver = class {
    constructor(callback) {
        this.callback = callback;
        this.targets = [];
        observers.push(this);
    }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
};

await import('../../src/js/modules/messages/message-scroller.js');
const Scroller = globalThis.window.MessageScroller;

function makeRow(id, offsetTop, height, connected = true) {
    return {
        dataset: { messageId: id },
        offsetTop,
        offsetHeight: height,
        isConnected: connected,
    };
}

/** Scroll container with the browser's clamp-to-content behaviour. */
function makeBox({ scrollTop = 0, scrollHeight = 0, clientHeight = 500 }) {
    let top = scrollTop;
    return {
        clientHeight,
        scrollHeight,
        get scrollTop() { return top; },
        set scrollTop(value) {
            const max = Math.max(0, this.scrollHeight - this.clientHeight);
            top = Math.max(0, Math.min(Number(value) || 0, max));
        },
    };
}

/** Install a row set and start anchoring on a fresh container. */
function setup(rows, box) {
    const list = {
        querySelectorAll(selector) { return selector === '.message' ? rows : []; },
    };
    const before = observers.length;
    const anchor = Scroller.setupScrollAnchor(list, box);
    assert.equal(observers.length, before + 1, 'one resize observer watches the list');
    const observer = observers[observers.length - 1];
    assert.deepEqual(observer.targets, [list], 'the observer watches the message list');
    return { list, anchor, observer };
}

test('an image loading above the viewport keeps the same row at the top', () => {
    const rows = [
        makeRow('m1', 0, 300),
        makeRow('m2', 300, 200),
        makeRow('m3', 500, 500),
        makeRow('m4', 1000, 500),
    ];
    const box = makeBox({ scrollTop: 500, scrollHeight: 1500 });
    const { observer } = setup(rows, box);

    // m1's attachment finishes loading: everything below it moves down 300.
    rows[0].offsetHeight = 600;
    rows[1].offsetTop = 600;
    rows[2].offsetTop = 800;
    rows[3].offsetTop = 1300;
    box.scrollHeight = 1800;
    observer.callback();

    assert.equal(box.scrollTop, 800, 'm3 stays at the top of the viewport instead of being pushed down');
});

test('a message appended below the viewport does not move the reader', () => {
    const rows = [
        makeRow('m1', 0, 300),
        makeRow('m2', 300, 200),
        makeRow('m3', 500, 500),
    ];
    const box = makeBox({ scrollTop: 500, scrollHeight: 2000 });
    const { observer } = setup(rows, box);

    rows.push(makeRow('m4', 1000, 400));
    box.scrollHeight = 2400;
    observer.callback();

    assert.equal(box.scrollTop, 500, 'growth below the viewport leaves the reader alone');
});

test('a repaint that replaces the anchor row re-finds it by message id', () => {
    const rows = [
        makeRow('m1', 0, 300),
        makeRow('m2', 300, 500),
    ];
    const box = makeBox({ scrollTop: 300, scrollHeight: 2000 });
    const { observer } = setup(rows, box);

    // The row is rebuilt: the old node is detached and a taller one lands
    // lower because an earlier message grew.
    rows[1].isConnected = false;
    rows[1] = makeRow('m2', 500, 500);
    box.scrollHeight = 2200;
    observer.callback();

    assert.equal(box.scrollTop, 500, 'the rebuilt row keeps the same viewport offset');
});

test('a reader pinned to the bottom stays pinned when content grows', () => {
    const rows = [
        makeRow('m1', 0, 500),
        makeRow('m2', 500, 500),
        makeRow('m3', 1000, 500),
        makeRow('m4', 1500, 500),
        makeRow('m5', 2000, 500),
    ];
    const box = makeBox({ scrollTop: 2500, scrollHeight: 3000 });
    setup(rows, box);

    // A 350px-tall attachment above the viewport loads (the CSS cap).
    box.scrollHeight = 3350;
    observers[observers.length - 1].callback();

    assert.equal(box.scrollTop, 2850, 'the view stays at the bottom instead of drifting 350px up');
});

test('a reader who scrolled away from the bottom is anchored, not snapped back', () => {
    const rows = [
        makeRow('m1', 0, 500),
        makeRow('m2', 500, 500),
        makeRow('m3', 1000, 500),
        makeRow('m4', 1500, 500),
        makeRow('m5', 2000, 500),
    ];
    const box = makeBox({ scrollTop: 2500, scrollHeight: 3000, clientHeight: 500 });
    const { anchor, observer } = setup(rows, box);

    // The reader scrolls up to the middle; the scroll listener re-captures.
    box.scrollTop = 1500;
    anchor.capture();

    // An image above loads and shifts every row down 100.
    for (const row of rows) row.offsetTop += 100;
    box.scrollHeight = 3100;
    observer.callback();

    assert.equal(box.scrollTop, 1600, 'the reader follows the anchored row by the growth delta');
    assert.equal(box.scrollTop < box.scrollHeight - box.clientHeight, true, 'and is not snapped to the bottom');
});

test('a restored channel offset is not overridden by a pending resize', () => {
    const rows = [makeRow('m1', 0, 500), makeRow('m2', 500, 500)];
    const box = makeBox({ scrollTop: 500, scrollHeight: 1000 });
    const { anchor, observer } = setup(rows, box);

    // A channel switch restores a saved offset: the anchor is invalidated.
    anchor.reset();
    box.scrollTop = 200;

    rows[0].offsetHeight = 800;
    rows[1].offsetTop = 800;
    box.scrollHeight = 1300;
    observer.callback();

    assert.equal(box.scrollTop, 200, 'the resize does not drag the reader away from the restored offset');
});
