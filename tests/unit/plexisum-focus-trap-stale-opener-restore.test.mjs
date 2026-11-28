// UX-119 regression: trapFocus()'s detach path restored focus to the opener
// captured when the trap was attached, without checking that the node was
// still connected or visible. A re-render can detach that opener, leaving
// keyboard focus on <body>. Sibling dialogs (ui-dialog / export-dialog /
// shortcut help) guard the opener; do the same here and fall back to a
// still-connected visible control. Plain stubs only; scalar/attribute
// assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

function nodeStub(opts = {}) {
    return {
        focusCalls: 0,
        isConnected: opts.detached !== true,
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
        listeners: [],
        addEventListener(name, fn) { this.listeners.push([name, fn]); },
        removeEventListener(name, fn) {
            this.listeners = this.listeners.filter(([n, f]) => !(n === name && f === fn));
        },
        contains(node) {
            return node === this.activeElement || node === this.body || bodyTargets.includes(node);
        },
    };
}

function panelStub() {
    return { querySelectorAll: () => [], contains: () => false };
}

const { trapFocus } = await import('../../src/js/suite/apps/plexisum/local-viewer/a11y.js');

test('a still-connected opener receives focus and no fallback is used', () => {
    const opener = nodeStub();
    const fallback = nodeStub();
    const doc = docStub(opener, [fallback]);
    const detach = trapFocus(panelStub(), doc);
    detach();
    assert.equal(opener.focusCalls, 1, 'the valid opener is focused');
    assert.equal(fallback.focusCalls, 0, 'the fallback is left alone');
    assert.equal(doc.listeners.length, 0, 'the document keydown listener is removed');
});

test('a detached opener falls back to a still-connected visible control', () => {
    const opener = nodeStub({ detached: true });
    const fallback = nodeStub();
    const doc = docStub(opener, [fallback]);
    trapFocus(panelStub(), doc)();
    assert.equal(opener.focusCalls, 0, 'the stale opener is never focused');
    assert.equal(fallback.focusCalls, 1, 'a live control receives focus');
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
        const doc = docStub(opener, [fallback]);
        trapFocus(panelStub(), doc)();
        assert.equal(opener.focusCalls, 0, `${label} opener is not focused`);
        assert.equal(fallback.focusCalls, 1, `${label} opener hands focus to the fallback`);
    }
});

test('no usable opener or fallback means no focus call and no throw', () => {
    const opener = nodeStub({ detached: true });
    const doc = docStub(opener, [nodeStub({ ariaHidden: true })]);
    const restore = trapFocus(panelStub(), doc);
    restore();
    assert.equal(opener.focusCalls, 0, 'the detached opener stays unfocused');
    assert.equal(typeof restore, 'function', 'detach remains callable');
});
