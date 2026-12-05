// UX regression: scrollToMessage() is the shared jump target for pinned
// messages, search results, reply jumps, bookmarks and notifications.
// When the target is outside the loaded window, both the immediate lookup
// and the 200ms render-settle retry miss. The helper announced that miss
// ONLY in the visually-hidden #message-jump-live-region (pcx-sr-only), so
// sighted users -- whose origin modal the callers have already closed --
// saw nothing: no explanation, and no way to retry once the channel or
// message finished loading. The final miss must also surface a visible
// notice with a Retry control that re-runs the jump for the same id, and
// a successful jump must clear the notice.
// Plain-object stubs only: scalar/attribute assertions, no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';

const STATUS_ID = 'message-jump-live-region';
const NOTICE_ID = 'message-jump-notice';
const VISIBLE_TEXT = 'Message not found. It may not be loaded yet.';

let targetEl = null;
const scrolls = [];

function makeEl(tagName) {
    const el = {
        tagName: String(tagName).toUpperCase(),
        id: '',
        className: '',
        type: '',
        textContent: '',
        attrs: Object.create(null),
        children: [],
        listeners: Object.create(null),
        parent: null,
        removed: false,
        setAttribute(name, value) { this.attrs[name] = String(value); },
        appendChild(child) { child.parent = this; this.children.push(child); return child; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        remove() {
            this.removed = true;
            if (this.parent) {
                const i = this.parent.children.indexOf(this);
                if (i >= 0) this.parent.children.splice(i, 1);
                this.parent = null;
            }
        },
    };
    return el;
}

const body = makeEl('body');

function findById(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (const child of node.children) {
        const hit = findById(child, id);
        if (hit) return hit;
    }
    return null;
}

globalThis.document = {
    body,
    documentElement: makeEl('html'),
    getElementById(id) { return findById(body, id); },
    createElement(tag) { return makeEl(tag); },
    querySelector() { return targetEl; },
};
globalThis.window = {
    location: { origin: 'https://plexichat.example' },
    matchMedia() { return { matches: false }; },
};

const { scrollToMessage } = await import('../../src/js/ui/markdown.js');

const realSetTimeout = globalThis.setTimeout;

/** Run a jump while capturing (not firing) the 200ms retry callback. */
function jumpWithCapturedRetry(id) {
    let retryFn = null;
    globalThis.setTimeout = (fn, ms) => {
        if (ms === 200) { retryFn = fn; return 0; }
        return realSetTimeout(fn, ms);
    };
    try {
        scrollToMessage(id);
    } finally {
        globalThis.setTimeout = realSetTimeout;
    }
    return retryFn;
}

function reset() {
    body.children.length = 0;
    targetEl = null;
    scrolls.length = 0;
}

function makeTarget() {
    return {
        attributes: Object.create(null),
        classList: { added: [], remove() {}, add(c) { this.added.push(c); } },
        get offsetWidth() { return 120; },
        scrollIntoView(options) { scrolls.push(options); },
        setAttribute(name, value) { this.attributes[name] = String(value); },
        focus() {},
    };
}

function noticeButton(notice, label) {
    return notice.children.find((c) => c.tagName === 'BUTTON' && c.textContent === label) || null;
}

test('a failed jump shows a visible notice with explanation and Retry', () => {
    reset();
    const retryFn = jumpWithCapturedRetry('msg-not-loaded');
    assert.equal(typeof retryFn, 'function', 'a 200ms retry is scheduled on a miss');
    assert.equal(findById(body, NOTICE_ID), null, 'no visible notice before the retry confirms the miss');

    retryFn();

    // Screen-reader announcement is retained...
    const region = findById(body, STATUS_ID);
    assert.equal(region && region.textContent, 'Message not found.', 'sr announcement retained');
    // ...and sighted users now get a visible explanation.
    const notice = findById(body, NOTICE_ID);
    assert.equal(notice === null, false, 'a visible notice is rendered on final miss');
    assert.equal(notice.className.includes('toast'), true, 'notice uses the toast surface');
    assert.equal(notice.className.includes('warning'), true, 'notice carries the warning cue');
    assert.equal(notice.className.includes('pcx-sr-only'), false, 'notice is not visually hidden');
    const textEl = notice.children.find((c) => c.tagName === 'SPAN');
    assert.equal(textEl && textEl.textContent, VISIBLE_TEXT, 'notice explains the failure');
    const retry = noticeButton(notice, 'Retry');
    assert.equal(retry === null, false, 'notice offers a Retry control');
    assert.equal(retry.type, 'button', 'Retry is a real button');
    assert.equal(typeof retry.listeners.click, 'function', 'Retry has a click handler');
});

test('Retry re-runs the jump and clears the notice once the target loads', () => {
    reset();
    const retryFn = jumpWithCapturedRetry('msg-late');
    retryFn();
    const notice = findById(body, NOTICE_ID);
    assert.equal(notice === null, false, 'notice shown after the failed jump');

    // The message finishes loading (user scrolled / channel settled), then
    // the user activates Retry. Capture any follow-up 200ms retry so a
    // still-missing target cannot leak a real timer past the test.
    targetEl = makeTarget();
    let followUp = null;
    globalThis.setTimeout = (fn, ms) => {
        if (ms === 200) { followUp = fn; return 0; }
        return realSetTimeout(fn, ms);
    };
    try {
        noticeButton(notice, 'Retry').listeners.click();
    } finally {
        globalThis.setTimeout = realSetTimeout;
    }

    assert.equal(scrolls.length, 1, 'Retry scrolls to the now-loaded target');
    assert.equal(scrolls[0].block, 'center', 'Retry uses the same centered jump');
    assert.equal(notice.removed, true, 'notice is removed on retry');
    assert.equal(findById(body, NOTICE_ID), null, 'no stale notice remains after a landed jump');
    assert.equal(followUp, null, 'no further retry is scheduled after success');
});

test('Dismiss removes the notice without scrolling', () => {
    reset();
    const retryFn = jumpWithCapturedRetry('msg-gone');
    retryFn();
    const notice = findById(body, NOTICE_ID);
    assert.equal(notice === null, false, 'notice shown after the failed jump');

    const dismiss = notice.children.find(
        (c) => c.tagName === 'BUTTON' && c.attrs['aria-label'] === 'Dismiss',
    );
    assert.equal(dismiss === undefined, false, 'notice offers a dismiss control');
    dismiss.listeners.click();

    assert.equal(notice.removed, true, 'dismiss removes the notice');
    assert.equal(scrolls.length, 0, 'dismiss does not scroll anywhere');
});
