// Regression: showPopover() arms `mousedown`/`keydown` document listeners on a
// zero-delay timer so the opening click does not immediately close the popover.
// A popover closed before that timer fired had its `_cleanup()` run while no
// listeners were registered; the timer then armed them for a popover that was
// already gone. Nothing owned that node any more, so every rapid open/close
// leaked a listener pair on `document` (unbounded accumulation on repeated
// open). The deferral timer is now cancelled and guarded on close.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showPopover, closePopover } = await import(
    '../../src/js/plexiscribe/toolbar/popovers.js'
);

// Track the document listeners showPopover manages. A Set of (type, fn) pairs
// reflects what is actually registered, so "removed before it was added"
// cannot be mistaken for a successful removal.
const live = new Set();
let nextId = 0;
const trackedTypes = new Set(['mousedown', 'keydown']);
function key(type, fn) {
    if (fn.__popoverListenerId === undefined) fn.__popoverListenerId = ++nextId;
    return `${type}:${fn.__popoverListenerId}`;
}
const add = document.addEventListener.bind(document);
const remove = document.removeEventListener.bind(document);
document.addEventListener = (type, fn, opts) => {
    if (trackedTypes.has(type)) live.add(key(type, fn));
    return add(type, fn, opts);
};
document.removeEventListener = (type, fn, opts) => {
    if (trackedTypes.has(type)) live.delete(key(type, fn));
    return remove(type, fn, opts);
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

function anchor() {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return button;
}

afterEach(() => {
    closePopover();
    document.body.innerHTML = '';
    live.clear();
});

test('rapid open/close cycles leave zero armed document listeners', async () => {
    closePopover();
    const btn = anchor();
    const cycles = 50;

    for (let i = 0; i < cycles; i += 1) {
        showPopover(btn, document.createElement('div'));
        closePopover();
    }
    await flush(); // let every deferred arming timer (that should not arm) run

    assert.equal(live.size === 0, true,
        `expected no leaked document listeners after ${cycles} rapid cycles, saw ${live.size}`);
    assert.equal(document.querySelectorAll('.plexiscribe-popover').length === 0, true,
        'no popover nodes left in the DOM');
});

test('a normally opened popover still arms listeners and a close disarms them', async () => {
    closePopover();
    const btn = anchor();

    showPopover(btn, document.createElement('div'));
    await flush();
    assert.equal(live.size === 2, true,
        `expected the mousedown + keydown pair once the deferred timer runs, saw ${live.size}`);
    assert.equal(document.querySelectorAll('.plexiscribe-popover').length === 1, true,
        'the popover is mounted while open');

    closePopover();
    assert.equal(live.size === 0, true, 'close removes both listeners');
    assert.equal(document.querySelectorAll('.plexiscribe-popover').length === 0, true,
        'close removes the popover node');
});

test('opening again after a rapid close does not accumulate listeners', async () => {
    closePopover();
    const btn = anchor();

    showPopover(btn, document.createElement('div'));
    closePopover(); // closed before the deferral timer runs
    showPopover(btn, document.createElement('div'));
    await flush(); // both the cancelled and the surviving timer pass

    assert.equal(live.size === 2, true,
        `only the surviving popover's listeners should be armed, saw ${live.size}`);

    closePopover();
    assert.equal(live.size === 0, true, 'the final close disarms everything');
});
