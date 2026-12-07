// UX-71 focused regression: the PlexiSum share-link copy button flipped its
// visible label to "Copied!" without exposing the flip as a live region, so
// assistive tech received no inline confirmation (unlike the invite-copy
// affordance). Plain stubs + scalar/attribute assertions only; no happy-dom
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

class El {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.attrs = {};
        this.listeners = {};
        this.textContent = '';
        this.style = {};
        this.value = '';
    }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) { return this.attrs[name] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatch(type) { (this.listeners[type] || []).forEach((fn) => fn()); }
    append() {}
    remove() {}
    select() {}
}

const toasts = [];
let failCopy = false;

globalThis.window = {
    showToast: (message, type) => { toasts.push({ message: String(message), type: String(type) }); },
    i18n: { t: () => undefined },
};
globalThis.document = {
    createElement: (tag) => new El(tag),
    body: new El('body'),
    execCommand: () => false,
};
Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
        clipboard: {
            writeText: async () => { if (failCopy) throw new Error('clipboard blocked'); },
        },
    },
});

const { createShareLinkCopyButton } = await import('../../src/js/suite/apps/plexisum/workspace/share-copy.js');

function reset() { toasts.length = 0; failCopy = false; }
// Flush the clipboard promise chain (microtasks) without advancing timers.
const flush = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

test('the copy button exposes its label flip as a polite live region', () => {
    reset();
    const button = createShareLinkCopyButton('https://x.test/suite/sum/share/7');
    assert.equal(button.getAttribute('aria-live'), 'polite', 'confirmation is announced politely');
    assert.equal(button.getAttribute('aria-atomic'), 'true', 'the whole new label is announced');
    assert.equal(button.type, 'button', 'the native button role is preserved');
});

test('the announced confirmation is the copied label', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const button = createShareLinkCopyButton('https://x.test/suite/sum/share/7');
    button.dispatch('click');
    await flush();
    assert.equal(button.textContent, 'Copied!', 'the announced text is the confirmation');
    assert.equal(toasts.length, 1, 'the outcome is also reported through the toast');
    assert.equal(toasts[0].type, 'success');
    assert.equal(button.getAttribute('aria-live'), 'polite', 'still polite after the copy');
});

test('a failed copy announces no stale success label', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    failCopy = true;
    const button = createShareLinkCopyButton('https://x.test/suite/sum/share/7');
    button.dispatch('click');
    await flush();
    assert.equal(button.textContent, 'Copy link', 'failure keeps the idle label');
    assert.equal(toasts.length, 1, 'the failure is reported');
    assert.equal(toasts[0].type, 'error');
    assert.equal(button.getAttribute('aria-live'), 'polite', 'the region is unchanged by failure');
});
