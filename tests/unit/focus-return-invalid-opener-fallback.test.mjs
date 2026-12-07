// UX-83 regression: a focus-return helper must not call focus() on an opener
// that was detached or hidden while a dialog was open -- that leaves keyboard
// focus on <body> or on a node no screen reader announces. Plain stubs only;
// scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

function nodeStub(opts = {}) {
    return {
        focusCalls: 0,
        isConnected: opts.detached ? false : true,
        disabled: opts.disabled === true,
        style: { display: opts.displayNone ? 'none' : '' },
        focus() { this.focusCalls += 1; },
        hasAttribute(name) {
            if (name === 'inert') return opts.inert === true;
            if (name === 'hidden') return opts.hidden === true;
            return false;
        },
        getAttribute(name) {
            return name === 'aria-hidden' && opts.ariaHidden ? 'true' : null;
        },
        closest() { return null; },
    };
}

function docStub(opener, bodyTargets = []) {
    return {
        activeElement: opener,
        body: { nodeName: 'BODY', querySelectorAll: () => bodyTargets },
        documentElement: { nodeName: 'HTML' },
        contains(node) {
            return node === this.activeElement || node === this.body || bodyTargets.includes(node);
        },
    };
}

const { captureFocusReturn } = await import(
    '../../src/js/suite/apps/plexistash/focus-trap.js'
);

test('a live opener still receives focus and no fallback is used', () => {
    const opener = nodeStub();
    const fallback = nodeStub();
    globalThis.document = docStub(opener, [fallback]);
    captureFocusReturn(fallback)();
    assert.equal(opener.focusCalls, 1, 'the valid opener is focused');
    assert.equal(fallback.focusCalls, 0, 'the fallback is left alone');
});

test('a detached opener falls back to the first visible body control', () => {
    const opener = nodeStub({ detached: true });
    const fallback = nodeStub();
    globalThis.document = docStub(opener, [fallback]);
    captureFocusReturn()();
    assert.equal(opener.focusCalls, 0, 'the detached opener is never focused');
    assert.equal(fallback.focusCalls, 1, 'a real visible control gets focus');
});

test('aria-hidden, inert, hidden and display:none openers are skipped', () => {
    const cases = [
        ['aria-hidden', { ariaHidden: true }],
        ['inert', { inert: true }],
        ['hidden', { hidden: true }],
        ['display:none', { displayNone: true }],
    ];
    for (const [label, opts] of cases) {
        const opener = nodeStub(opts);
        const fallback = nodeStub();
        globalThis.document = docStub(opener, [fallback]);
        captureFocusReturn()();
        assert.equal(opener.focusCalls, 0, `${label} opener is not focused`);
        assert.equal(fallback.focusCalls, 1, `${label} opener hands focus to the fallback`);
    }
});

test('an explicit fallback wins over the body default and restore is idempotent', () => {
    const opener = nodeStub({ detached: true });
    const explicit = nodeStub();
    const bodyFirst = nodeStub();
    globalThis.document = docStub(opener, [bodyFirst, explicit]);
    const restore = captureFocusReturn(explicit);
    restore();
    restore();
    assert.equal(opener.focusCalls, 0, 'detached opener is skipped');
    assert.equal(explicit.focusCalls, 1, 'explicit fallback is focused exactly once');
    assert.equal(bodyFirst.focusCalls, 0, 'the body default is not used');
});

test('no usable target means no focus call and no throw', () => {
    const opener = nodeStub({ detached: true });
    globalThis.document = docStub(opener, [nodeStub({ ariaHidden: true })]);
    captureFocusReturn()(); // must not throw or focus <body>
    const body = { nodeName: 'BODY', focus() { throw new Error('body focused'); } };
    globalThis.document = { activeElement: body, body };
    captureFocusReturn()();
    assert.equal(typeof captureFocusReturn(), 'function', 'restore is always callable');
});
