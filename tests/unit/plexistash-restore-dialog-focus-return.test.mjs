// UX-141 regression: the PlexiStash restore-confirmation dialog removed its
// focused overlay on every close path (Cancel, confirm, backdrop, Escape) with
// no focus restoration, stranding keyboard focus on <body>. It now reuses the
// shared captureFocusReturn helper: a live opener is focused, a stale opener
// falls back to a still-visible control. Plain stubs only; scalar/attribute
// assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

function nodeStub(tag = 'div', opts = {}) {
    return {
        tagName: tag.toUpperCase(),
        nodeName: tag.toUpperCase(),
        className: '',
        textContent: '',
        type: '',
        children: [],
        parentElement: null,
        attrs: Object.create(null),
        listeners: Object.create(null),
        focusCalls: 0,
        disabled: opts.disabled === true,
        isConnected: opts.detached !== true,
        style: { display: opts.displayNone ? 'none' : '' },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) {
            return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
        },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
        removeAttribute(k) { delete this.attrs[k]; },
        closest() { return null; },
        contains(el) {
            return el === this || this.children.some((c) => c === el || (c.contains && c.contains(el)));
        },
        append(...els) { for (const el of els) this.appendChild(el); },
        appendChild(el) { el.parentElement = this; this.children.push(el); return el; },
        remove() {
            if (this.parentElement) {
                const i = this.parentElement.children.indexOf(this);
                if (i >= 0) this.parentElement.children.splice(i, 1);
                this.parentElement = null;
            }
            this.isConnected = false;
        },
        addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
        removeEventListener(t, fn) {
            const list = this.listeners[t];
            if (!list) return;
            const i = list.indexOf(fn);
            if (i >= 0) list.splice(i, 1);
        },
        dispatch(t, ev) { (this.listeners[t] || []).slice().forEach((fn) => fn(ev)); },
        querySelectorAll() { return []; },
        focus() { this.focusCalls += 1; globalThis.document.activeElement = this; },
    };
}

function makeDoc(opener, bodyControls) {
    const body = nodeStub('body');
    body.querySelectorAll = () => bodyControls;
    const html = nodeStub('html');
    globalThis.document = {
        activeElement: opener,
        body,
        documentElement: html,
        contains(node) {
            if (!node) return false;
            if (node === body || node === html) return true;
            return node.isConnected !== false;
        },
        createElement(tag) { return nodeStub(tag); },
    };
    body.appendChild(opener);
    for (const c of bodyControls) body.appendChild(c);
    return globalThis.document;
}

const { createRestoreDialog } = await import(
    '../../src/js/suite/apps/plexistash/versions.js'
);

function setup(opts = {}) {
    const opener = nodeStub('button', opts.opener || {});
    opener.textContent = 'Restore';
    const fallback = nodeStub('button');
    fallback.textContent = 'History';
    makeDoc(opener, [fallback]);
    const handle = createRestoreDialog({
        itemName: 'draft.txt',
        version: { created_at: '1700000000000' },
    });
    document.body.appendChild(handle.element);
    handle.focus();
    return { opener, fallback, handle };
}

function actions(handle) {
    return handle.element.children[0].children[2].children;
}

test('Cancel returns focus to the live opener and leaves the fallback unused', () => {
    const { opener, fallback, handle } = setup();
    assert.equal(document.activeElement !== opener, true, 'focus moved into the dialog on open');
    const cancel = actions(handle)[0];
    cancel.dispatch('click', { target: cancel });
    assert.equal(opener.focusCalls, 1, 'the live opener is focused exactly once');
    assert.equal(fallback.focusCalls, 0, 'the fallback is left alone');
});

test('Escape dismissal also restores focus to the opener', () => {
    const { opener, fallback, handle } = setup();
    const dialog = handle.element.children[0];
    dialog.dispatch('keydown', {
        key: 'Escape', preventDefault() {}, stopPropagation() {},
    });
    assert.equal(opener.focusCalls, 1, 'the opener is focused on Escape');
    assert.equal(fallback.focusCalls, 0, 'the fallback is unused');
});

test('a detached opener is skipped and a still-connected visible control is focused', () => {
    const { opener, fallback, handle } = setup();
    opener.remove();
    const cancel = actions(handle)[0];
    cancel.dispatch('click', { target: cancel });
    assert.equal(opener.focusCalls, 0, 'the detached opener is never focused');
    assert.equal(fallback.focusCalls, 1, 'a visible control receives focus');
});

test('a hidden or disabled opener is skipped and close is idempotent', () => {
    for (const opts of [{ attrs: { hidden: '' } }, { disabled: true }]) {
        const { opener, fallback, handle } = setup({ opener: opts });
        if (opts.attrs) opener.setAttribute('hidden', '');
        handle.close();
        handle.close();
        assert.equal(opener.focusCalls, 0, 'an invalid opener is never focused');
        assert.equal(fallback.focusCalls, 1, 'the fallback is focused exactly once');
    }
});
