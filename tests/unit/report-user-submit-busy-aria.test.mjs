/**
 * A11y regression: the "Report User" submit handler disabled its button and
 * painted a "Submitting..." label while PlexiAPI.reportUser() was in flight,
 * but never set aria-busy -- unlike its sibling async submit handlers (status,
 * presence, enhanced report), which mark both the control and the in-flight
 * region busy and clear it on every completion path.
 * Plain stubs; scalar / attribute assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
win.renderSpinner = () => '';

// Some imported modules reach for a real dialog node on the success path.
const hostModal = document.createElement('div');
hostModal.id = 'report-user-modal';
document.body.appendChild(hostModal);

const { submitUserReport } = await import('../../src/js/friends/context-menu.js');

function stubEl(value = '') {
    return {
        value,
        textContent: '',
        innerHTML: '',
        disabled: false,
        dataset: {},
        attrs: Object.create(null),
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) {
            return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
        },
        removeAttribute(k) { delete this.attrs[k]; },
    };
}

function modalStub() {
    return {
        dataset: { userId: 'user-busy-1' },
        attrs: Object.create(null),
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) {
            return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
        },
        removeAttribute(k) { delete this.attrs[k]; },
    };
}

function install(fields, toasts) {
    const origGet = document.getElementById.bind(document);
    document.getElementById = (id) => (id in fields ? fields[id] : origGet(id));
    win.showToast = (message, kind) => toasts.push({ message: String(message), kind: String(kind) });
    return () => { document.getElementById = origGet; };
}

function fieldsFor(btn) {
    return {
        'report-user-category': stubEl('harassment'),
        'report-user-reason': stubEl('spam account'),
        'report-user-details': stubEl(''),
        'submit-user-report-btn': btn,
    };
}

test('user report submit marks button and dialog aria-busy in flight and clears on success', async () => {
    const btn = stubEl();
    const modal = modalStub();
    const toasts = [];
    const restore = install(fieldsFor(btn), toasts);
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    globalThis.PlexiAPI = { reportUser: () => { calls += 1; return gate; } };
    try {
        const pending = submitUserReport(modal);
        await Promise.resolve();
        assert.equal(calls, 1, 'the report POST started');
        assert.equal(btn.disabled, true, 'button disabled in flight');
        assert.match(btn.innerHTML, /Submitting/, 'visible busy label present');
        assert.equal(btn.getAttribute('aria-busy'), 'true', 'button aria-busy while in flight');
        assert.equal(modal.getAttribute('aria-busy'), 'true', 'dialog region aria-busy while in flight');

        release({});
        await pending;
        assert.equal(btn.disabled, false, 'button re-enabled after success');
        assert.equal(btn.getAttribute('aria-busy'), null, 'button aria-busy cleared on success');
        assert.equal(modal.getAttribute('aria-busy'), null, 'dialog aria-busy cleared on success');
        assert.equal(btn.textContent, 'Submit Report', 'label restored');
    } finally {
        restore();
    }
});

test('user report submit clears aria-busy when the request rejects', async () => {
    const btn = stubEl();
    const modal = modalStub();
    const toasts = [];
    const restore = install(fieldsFor(btn), toasts);
    globalThis.PlexiAPI = { reportUser: async () => { throw new Error('offline'); } };
    try {
        await submitUserReport(modal);
        assert.equal(btn.disabled, false, 'button re-enabled after rejection');
        assert.equal(btn.getAttribute('aria-busy'), null, 'button aria-busy cleared on rejection');
        assert.equal(modal.getAttribute('aria-busy'), null, 'dialog aria-busy cleared on rejection');
        assert.ok(toasts.some((t) => t.kind === 'error'), 'failure announced');
    } finally {
        restore();
    }
});

test('user report submit clears aria-busy on a resolved API error', async () => {
    const btn = stubEl();
    const modal = modalStub();
    const toasts = [];
    const restore = install(fieldsFor(btn), toasts);
    globalThis.PlexiAPI = { reportUser: async () => ({ error: { message: 'refused' } }) };
    try {
        await submitUserReport(modal);
        assert.equal(btn.disabled, false, 'button re-enabled after API error');
        assert.equal(btn.getAttribute('aria-busy'), null, 'button aria-busy cleared on API error');
        assert.equal(modal.getAttribute('aria-busy'), null, 'dialog aria-busy cleared on API error');
        assert.ok(toasts.some((t) => t.kind === 'error'), 'API error announced');
    } finally {
        restore();
    }
});
