// UX-125 regression: closing the suite command palette must not focus a stale
// opener (detached / disabled / inert / hidden / aria-hidden / display:none).
// Plain stubs only; scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

import { resolvePaletteFocusTarget } from '../../src/js/suite/shared/command-palette.js';

function control(opts = {}) {
    return {
        id: opts.id || 'ctrl',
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

function docStub(opener, bodyNodes = []) {
    return {
        activeElement: opener,
        body: { nodeName: 'BODY', querySelectorAll: () => bodyNodes },
        documentElement: { nodeName: 'HTML' },
        contains(node) {
            return node === this.activeElement || node === this.body || bodyNodes.includes(node);
        },
    };
}

function focusWith(openerOpts, bodyNodes) {
    const opener = control({ id: 'opener', ...openerOpts });
    const doc = docStub(opener, bodyNodes);
    const target = resolvePaletteFocusTarget(opener, doc, null);
    if (target && typeof target.focus === 'function') target.focus();
    return { opener, target };
}

test('a live opener is focused and the fallback is left alone', () => {
    const fallback = control({ id: 'fallback' });
    const { opener, target } = focusWith({}, [fallback]);
    assert.equal(target.id, 'opener');
    assert.equal(opener.focusCalls, 1);
    assert.equal(fallback.focusCalls, 0);
});

test('a detached opener falls back to the first still-connected body control', () => {
    const first = control({ id: 'first' });
    const second = control({ id: 'second' });
    const { opener, target } = focusWith({ detached: true }, [first, second]);
    assert.equal(opener.focusCalls, 0);
    assert.equal(target.id, 'first');
    assert.equal(first.focusCalls, 1);
    assert.equal(second.focusCalls, 0);
});

test('disabled, inert, hidden, aria-hidden and display:none openers are skipped', () => {
    const cases = [
        ['disabled', { disabled: true }],
        ['inert', { inert: true }],
        ['hidden', { hidden: true }],
        ['aria-hidden', { ariaHidden: true }],
        ['display:none', { displayNone: true }],
    ];
    for (const [label, opts] of cases) {
        const fallback = control({ id: 'fallback-' + label });
        const { opener, target } = focusWith(opts, [fallback]);
        assert.equal(opener.focusCalls, 0, `${label} opener is not focused`);
        assert.equal(target.id, fallback.id, `${label} opener hands focus to the fallback`);
        assert.equal(fallback.focusCalls, 1, `${label} fallback is focused once`);
    }
});

test('the closing palette is never chosen as the fallback', () => {
    const inside = control({ id: 'palette-input' });
    const outside = control({ id: 'outside' });
    const root = { contains(node) { return node === inside; } };
    const opener = control({ id: 'opener', detached: true });
    const doc = docStub(opener, [inside, outside]);
    const target = resolvePaletteFocusTarget(opener, doc, root);
    assert.equal(target.id, 'outside');
});

test('no usable target resolves to null and throws nothing', () => {
    const opener = control({ id: 'opener', detached: true });
    const doc = docStub(opener, [control({ id: 'hidden', hidden: true })]);
    const target = resolvePaletteFocusTarget(opener, doc, null);
    assert.equal(target, null);
});
