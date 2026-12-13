// UX-183 focused regression: PlexiStash's share-link copy button flipped its
// visible label to "Copied!" and reset it on a short timer, but the flip was
// never exposed as a live announcement. Screen-reader users still reading the
// surrounding share panel therefore missed the confirmation, while the
// sibling PlexiSum and invite-copy affordances expose the same flip through a
// persistent polite/atomic region. Keep the visual flip; announce via the
// region. Plain stubs + scalar/attribute assertions only; no happy-dom and no
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

class El {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.attrs = Object.create(null);
        this.children = [];
        this.listeners = Object.create(null);
        this.textContent = '';
        this.style = Object.create(null);
        this.value = '';
    }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatch(type) { (this.listeners[type] || []).forEach((fn) => fn()); }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.children.push(node); return node; }
    select() {}
    remove() {}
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

const { renderShareLink } = await import('../../src/js/suite/apps/plexistash/sharing.js');

function reset() { toasts.length = 0; failCopy = false; }
function copyButton(node) { return node.children.find((child) => child.tagName === 'BUTTON'); }
// Flush the clipboard promise chain (microtasks) without advancing timers.
const flush = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

test('the copy button is a persistent polite atomic announcement region', () => {
    reset();
    const button = copyButton(renderShareLink('https://x.test/s?token=t'));
    assert.ok(button, 'the share link exposes a copy button');
    assert.equal(button.getAttribute('aria-live'), 'polite', 'the confirmation is announced politely');
    assert.equal(button.getAttribute('aria-atomic'), 'true', 'the whole new label is announced');
    assert.equal(button.type, 'button', 'the native button role is preserved');
});

test('the transient Copied label is announced on the persistent region', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const button = copyButton(renderShareLink('https://x.test/s?token=t'));
    button.dispatch('click');
    await flush();

    assert.equal(button.textContent, 'Copied!', 'the status message is the confirmation');
    assert.equal(button.getAttribute('aria-live'), 'polite', 'still polite while the message is shown');
    assert.equal(button.getAttribute('aria-atomic'), 'true', 'still atomic while the message is shown');
    assert.equal(toasts.length, 1, 'the outcome is also reported through the toast');
    assert.equal(toasts[0].type, 'success');

    t.mock.timers.tick(1200);
    assert.equal(button.textContent, 'Copy link', 'the visual message is removed on the short timer');
    assert.equal(button.getAttribute('aria-live'), 'polite', 'the region persists after the message clears');
    assert.equal(button.getAttribute('aria-atomic'), 'true', 'the region keeps atomic semantics');
});

test('a failed copy leaves no stale success announcement', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    failCopy = true;
    const button = copyButton(renderShareLink('https://x.test/s?token=t'));
    button.dispatch('click');
    await flush();

    assert.equal(button.textContent, 'Copy link', 'failure keeps the idle label');
    assert.equal(button.getAttribute('aria-live'), 'polite', 'the region is unchanged by failure');
    assert.equal(button.getAttribute('aria-atomic'), 'true', 'the region is unchanged by failure');
    assert.equal(toasts.length, 1, 'the failure is reported');
    assert.equal(toasts[0].type, 'error');
});
