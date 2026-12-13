// Bounded regression for the share-link copy affordance. The button used to
// fire a bare `navigator.clipboard.writeText(...)` with `.catch(() => select())`:
// a successful copy showed no confirmation, a rejected copy was silent apart
// from selecting the field, and the button never changed state or reset. Scalar
// assertions + plain stubs only (no happy-dom DOM deep-diff).
//
// The feedback reset is a 1200 ms timer, so this file drives it with Node's
// fake timers instead of sleeping 1300 ms and hoping the event loop was on
// time: a loaded runner could delay the timer past the sleep and flake.
import test from 'node:test';
import assert from 'node:assert/strict';

class El {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.attrs = {};
        this.children = [];
        this.listeners = {};
        this.textContent = '';
        this.style = {};
        this.value = '';
    }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) { return this.attrs[name] ?? null; }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.children.push(node); return node; }
    select() {}
    remove() {}
    dispatch(type) { this.listeners[type]?.(); }
}

const toasts = [];
const copies = [];
let failCopy = false;

globalThis.window = {
    showToast: (message, type) => { toasts.push({ message: String(message), type: String(type) }); },
    // No catalog installed by default: the English fallbacks must still work.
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
            writeText: async (value) => {
                copies.push(String(value));
                if (failCopy) throw new Error('clipboard blocked');
            },
        },
    },
});

const { renderShareLink } = await import('../../src/js/suite/apps/plexistash/sharing.js');

function reset() {
    toasts.length = 0;
    copies.length = 0;
    failCopy = false;
    globalThis.window.i18n.t = () => undefined;
}
function copyButton(node) {
    return node.children.find((child) => child.tagName === 'BUTTON');
}
// Flush the clipboard promise chain (microtasks) without advancing timers.
const flush = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

test('a successful copy confirms, acknowledges on the button, then resets it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const node = renderShareLink('https://x.test/s?token=t');
    const button = copyButton(node);
    assert.ok(button, 'the share link exposes a copy button');
    const original = button.textContent;

    button.dispatch('click');
    await flush();

    assert.equal(copies.length, 1, 'the link is written to the clipboard');
    assert.equal(toasts.length, 1, 'success is reported to the user');
    assert.equal(toasts[0].type, 'success');
    assert.notEqual(button.textContent, original, 'the button acknowledges the copy');

    t.mock.timers.tick(1200);
    assert.equal(button.textContent, original, 'the button label is reset after the feedback window');
});

test('a failed copy reports an error and leaves no stale success state', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    failCopy = true;
    const node = renderShareLink('https://x.test/s?token=t');
    const button = copyButton(node);

    button.dispatch('click');
    await flush();

    assert.equal(toasts.length, 1, 'a rejected copy is reported, not silent');
    assert.equal(toasts[0].type, 'error');
    assert.equal(button.textContent, 'Copy link', 'no stale success label after a failure');
});

test('copy feedback strings are i18n-aware', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    globalThis.window.i18n.t = (key) => (key === 'plexistash.share.copied' ? 'Lien copié' : undefined);
    const node = renderShareLink('https://x.test/s?token=t');
    copyButton(node).dispatch('click');
    await flush();

    assert.ok(
        toasts.some((t) => t.message === 'Lien copié'),
        'a translated success message is used when a catalog is installed',
    );
});
