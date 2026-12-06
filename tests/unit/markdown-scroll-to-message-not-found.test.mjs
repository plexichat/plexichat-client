// UX-66 regression: scrollToMessage() is the shared jump target for pinned
// messages, search results, reply jumps and bookmarks. When the target id is
// not in the loaded window (e.g. a search hit outside the rendered slice),
// both the immediate lookup and the 200ms render-settle retry miss. The helper
// used to return silently, so callers that hide a dialog (search-result
// activation) stranded focus on <body> with no screen-reader feedback. The
// final miss must announce "Message not found" in a polite live region.
// Plain-object stubs only: scalar/attribute assertions, no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';

const STATUS_ID = 'message-jump-live-region';
const NOT_FOUND = 'Message not found.';

let existingRegion = null;
let targetEl = null;

const region = {
    textContent: '',
    attrs: Object.create(null),
    setAttribute(name, value) { this.attrs[name] = String(value); },
};

const documentStub = {
    body: { appendChild(node) { existingRegion = node; } },
    getElementById(id) { return id === STATUS_ID ? existingRegion : null; },
    createElement() { return region; },
    // The target is absent from the loaded window by default.
    querySelector() { return targetEl; },
};

globalThis.document = documentStub;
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
    existingRegion = null;
    targetEl = null;
    region.textContent = '';
    for (const key of Object.keys(region.attrs)) delete region.attrs[key];
}

test('a target missing from the loaded window announces Message not found after the retry', () => {
    reset();
    const retryFn = jumpWithCapturedRetry('msg-not-loaded');
    assert.equal(typeof retryFn, 'function', 'a 200ms retry is scheduled on a miss');
    assert.equal(existingRegion, null, 'no announcement before the retry confirms the miss');

    retryFn();

    assert.equal(existingRegion === region, true, 'a live region is created and appended');
    assert.equal(region.textContent, NOT_FOUND, 'the failed jump is announced');
    assert.equal(region.attrs['aria-live'], 'polite', 'announcement is polite');
    assert.equal(region.attrs.role, 'status', 'region exposes status semantics');
});

test('a target that is present never announces and needs no retry', () => {
    reset();
    targetEl = {
        attributes: Object.create(null),
        classList: { remove() {}, add() {} },
        get offsetWidth() { return 120; },
        scrollIntoView() {},
        setAttribute(name, value) { this.attributes[name] = String(value); },
        focus() {},
    };
    const retryFn = jumpWithCapturedRetry('m-42');
    assert.equal(retryFn, null, 'no retry is scheduled when the target is found');
    assert.equal(existingRegion, null, 'no not-found region for a present target');
});
