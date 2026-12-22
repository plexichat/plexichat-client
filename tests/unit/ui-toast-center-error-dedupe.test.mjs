/**
 * Regression for the shared promise-backed toast center.
 *
 * #toast-announcer is a single live region. One failed action can reach it from
 * two paths in the same tick: promise() announces the rejection and rethrows,
 * and a caller catch calls error() again with the same text. A retry loop can
 * also fire the identical assertive failure repeatedly. Repeating that text
 * (the announcer flips a zero-width space to force a re-announcement) floods
 * assistive tech. Collapse identical assertive text inside a short window while
 * keeping polite re-announcements and distinct failures intact.
 *
 * Plain stubs + scalar/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function makeElement(doc) {
    return {
        ownerDocument: doc,
        className: '',
        textContent: '',
        hidden: false,
        type: '',
        style: {},
        parentNode: null,
        children: [],
        attrs: Object.create(null),
        isConnected: true,
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
        },
        removeAttribute(name) { delete this.attrs[name]; },
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name); },
        appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
        insertBefore(child, reference) {
            const existing = this.children.indexOf(child);
            if (existing !== -1) this.children.splice(existing, 1);
            const i = reference ? this.children.indexOf(reference) : -1;
            if (i === -1) this.children.push(child);
            else this.children.splice(i, 0, child);
            child.parentNode = this;
            return child;
        },
        removeChild(child) {
            const i = this.children.indexOf(child);
            if (i !== -1) this.children.splice(i, 1);
            child.parentNode = null;
            return child;
        },
        remove() { if (this.parentNode) this.parentNode.removeChild(this); },
        addEventListener() {},
        removeEventListener() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
    };
}

function makeDoc() {
    const doc = {
        byId: Object.create(null),
        defaultView: { matchMedia: () => ({ matches: true }) },
        addEventListener() {},
        createElement() { return makeElement(doc); },
        getElementById(id) { return this.byId[id] || null; },
    };
    doc.body = makeElement(doc);
    return doc;
}

// The module builds its default singleton at import time; install a document
// stub first so no DOM library is needed.
globalThis.document = makeDoc();
const { createToastManager } = await import('../../src/js/ui/toast-center.js');

function makeManager() {
    const doc = makeDoc();
    const container = makeElement(doc);
    const announcer = makeElement(doc);
    doc.byId['toast-container'] = container;
    doc.byId['toast-announcer'] = announcer;
    let text = '';
    let writes = 0;
    Object.defineProperty(announcer, 'textContent', {
        get() { return text; },
        set(value) { text = String(value); writes += 1; },
        configurable: true,
    });
    const manager = createToastManager({ doc, container, announcer });
    return { manager, announcer, writes: () => writes };
}

test('repeated identical failures write the shared live region only once', () => {
    const { manager, announcer, writes } = makeManager();
    manager.error('Failed to save settings', { id: 'save-1', duration: 0 });
    const first = writes();
    assert.equal(first, 1, 'the first failure is announced');

    // Two more paths for the same failed action: a retry and a catch handler.
    manager.error('Failed to save settings', { id: 'save-2', duration: 0 });
    manager.error('Failed to save settings', { id: 'save-3', duration: 0 });
    assert.equal(writes(), first, 'duplicate assertive text is not re-announced');
    assert.ok(announcer.textContent.includes('Failed to save settings'), 'the message is preserved');
    assert.equal(announcer.getAttribute('role'), 'alert');
    assert.equal(announcer.getAttribute('aria-live'), 'assertive');
    assert.equal(manager.getToasts().length, 3, 'visual toasts are untouched by the dedupe');
    manager.clear();
});

test('promise rejection plus a catch that re-toasts announces the failure once', async () => {
    const { manager, announcer, writes } = makeManager();
    const pending = manager.promise(Promise.reject(new Error('boom')), {
        pending: 'Working',
        error: () => 'Save failed',
        duration: 0,
    });
    await assert.rejects(pending, /boom/);
    const afterReject = writes();
    assert.ok(afterReject >= 1, 'the rejection announced its error toast');
    assert.ok(announcer.textContent.includes('Save failed'));
    assert.equal(announcer.getAttribute('aria-live'), 'assertive');

    // The caller's catch announces the same failure a second time.
    manager.error('Save failed', { duration: 0 });
    assert.equal(writes(), afterReject, 'the same failure is not announced twice');
    assert.equal(manager.getToasts().length, 1, 'the catch toast still appears visually');
    manager.clear();
});

test('distinct errors, polite repeats and polite-to-error escalation still announce', () => {
    const { manager, announcer, writes } = makeManager();
    manager.error('Disk full', { duration: 0 });
    const afterFirst = writes();
    manager.error('Network down', { duration: 0 });
    assert.equal(writes(), afterFirst + 1, 'a different failure still announces');

    manager.success('Copied', { id: 'copy', duration: 0 });
    const beforeRepeat = writes();
    manager.success('Copied', { id: 'copy', duration: 0 });
    assert.equal(writes(), beforeRepeat + 1, 'a repeated success still re-announces politely');

    manager.info('Conflict', { id: 'conflict', duration: 0 });
    const beforeEscalation = writes();
    manager.error('Conflict', { id: 'conflict', duration: 0 });
    assert.equal(writes(), beforeEscalation + 1, 'polite-to-error escalation still announces');
    assert.equal(announcer.getAttribute('role'), 'alert');
    manager.clear();
});

test('the same failure after the dedupe window announces again', () => {
    const { manager, writes } = makeManager();
    manager.error('Gateway timeout', { duration: 0 });
    const afterFirst = writes();
    manager.error('Gateway timeout', { duration: 0 });
    assert.equal(writes(), afterFirst, 'immediate repeat is collapsed');

    const realNow = Date.now;
    Date.now = () => realNow() + 5000;
    try {
        manager.error('Gateway timeout', { duration: 0 });
        assert.equal(writes(), afterFirst + 1, 'a later occurrence is fresh feedback');
    } finally {
        Date.now = realNow;
    }
    manager.clear();
});
