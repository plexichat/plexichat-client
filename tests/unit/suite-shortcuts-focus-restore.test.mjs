// UX-133 regression: the suite keyboard-shortcuts overlay is a dialog. Its
// close path used a bare `previousFocus.focus()` guarded only by `typeof`,
// so a re-render / detached / hidden opener dropped keyboard focus on <body>.
// The sibling command palette validates the opener and falls back to a live
// visible control; the overlay now does the same. Plain stubs only, scalar /
// attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveShortcutFocusTarget } from '../../src/js/suite/shared/shortcuts.js';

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
    const target = resolveShortcutFocusTarget(opener, doc, null);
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

test('the closing overlay is never chosen as the fallback', () => {
    const inside = control({ id: 'overlay-close' });
    const outside = control({ id: 'outside' });
    const opener = control({ id: 'opener', detached: true });
    const doc = docStub(opener, [inside, outside]);
    const root = { contains(node) { return node === inside; } };
    const target = resolveShortcutFocusTarget(opener, doc, root);
    assert.equal(target.id, 'outside');
});

test('no usable target resolves to null without throwing', () => {
    const opener = control({ id: 'opener', detached: true });
    const doc = docStub(opener, [control({ id: 'hidden', hidden: true })]);
    assert.equal(resolveShortcutFocusTarget(opener, doc, null), null);
});

test('the overlay close path routes focus through the guarded resolver', () => {
    const src = readFileSync(
        new URL('../../src/js/suite/shared/shortcuts.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        src.includes('resolveShortcutFocusTarget(previousFocus, doc, root)'),
        true,
        'doClose uses the validated focus resolver with the overlay excluded',
    );
    assert.equal(
        src.includes('previousFocus.focus();'),
        false,
        'the bare unguarded focus call is gone',
    );
});
