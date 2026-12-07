// UX-150 regression: the launcher switcher close path restored focus with a
// bare `state.switcherPreviousFocus.focus()` guarded only by `instanceof
// HTMLElement` -- no connectivity/visibility check and no fallback. A route
// change can detach or hide the opener while the switcher is open, leaving
// keyboard focus on <body>. The sibling card-menu helper validates the opener
// and falls back to a still-visible control; the switcher now does the same.
// Plain stubs only; scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveSwitcherFocusTarget } from '../../src/js/suite/launcher/switcher-focus.js';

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
        contains(node) { return node === this || Boolean(this._children && this._children.includes(node)); },
    };
}

function docStub(opener, bodyNodes = [], extra = []) {
    const known = [opener, ...bodyNodes, ...extra];
    return {
        activeElement: opener,
        body: { nodeName: 'BODY', querySelectorAll: () => bodyNodes },
        documentElement: { nodeName: 'HTML' },
        contains(node) {
            return node === this.body || node === this.documentElement || known.includes(node);
        },
    };
}

function focusWith(openerOpts, bodyNodes = [], fallbackOpts = null) {
    const opener = control({ id: 'opener', ...openerOpts });
    const fallback = fallbackOpts ? control({ id: 'switcher-button', ...fallbackOpts }) : null;
    const doc = docStub(opener, bodyNodes, fallback ? [fallback] : []);
    const target = resolveSwitcherFocusTarget(opener, doc, fallback, null);
    if (target && typeof target.focus === 'function') target.focus();
    return { opener, fallback, target };
}

test('a live opener is focused and the switcher-button fallback is left alone', () => {
    const { opener, fallback, target } = focusWith({}, [], {});
    assert.equal(target.id, 'opener');
    assert.equal(opener.focusCalls, 1);
    assert.equal(fallback.focusCalls, 0);
});

test('a detached opener is skipped and the still-connected switcher button gets focus', () => {
    const { opener, fallback, target } = focusWith({ detached: true }, [], {});
    assert.equal(opener.focusCalls, 0);
    assert.equal(target.id, 'switcher-button');
    assert.equal(fallback.focusCalls, 1);
});

test('disabled, inert, hidden, aria-hidden and display:none openers all fall back', () => {
    const cases = [
        ['disabled', { disabled: true }],
        ['inert', { inert: true }],
        ['hidden', { hidden: true }],
        ['aria-hidden', { ariaHidden: true }],
        ['display:none', { displayNone: true }],
    ];
    for (const [label, opts] of cases) {
        const { opener, fallback, target } = focusWith(opts, [], {});
        assert.equal(opener.focusCalls, 0, `${label} opener is not focused`);
        assert.equal(target.id, 'switcher-button', `${label} opener hands focus to the button`);
        assert.equal(fallback.focusCalls, 1, `${label} fallback focused once`);
    }
});

test('when the button is gone too, the first visible body control wins', () => {
    const inside = control({ id: 'switcher-item' });
    const outside = control({ id: 'outside' });
    const opener = control({ id: 'opener', detached: true });
    const doc = docStub(opener, [inside, outside]);
    const switcher = { contains(node) { return node === inside; } };
    const target = resolveSwitcherFocusTarget(opener, doc, null, switcher);
    assert.equal(target.id, 'outside', 'the closing switcher is excluded');
});

test('no usable target resolves to null without throwing', () => {
    const opener = control({ id: 'opener', detached: true });
    const doc = docStub(opener, [control({ id: 'hidden', hidden: true })]);
    assert.equal(resolveSwitcherFocusTarget(opener, doc, null, null), null);
});

test('the switcher close path routes focus through the guarded resolver', () => {
    const src = readFileSync(
        new URL('../../src/js/suite/launcher/shell.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        src.includes('resolveSwitcherFocusTarget(previous, document, switcherButton, switcher)'),
        true,
        'closeSwitcher uses the validated focus resolver with the button fallback',
    );
    assert.equal(
        src.includes('state.switcherPreviousFocus.focus();'),
        false,
        'the bare unguarded focus call is gone',
    );
});
