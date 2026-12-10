// Bounded regression for the PlexiSum share-link copy affordance. The button
// used to call `window.copyToClipboard(linkUrl)` with no success message and a
// bare `navigator.clipboard.writeText` fallback: a successful copy was silent,
// a rejected copy surfaced no outcome at that call site, and the button never
// changed state or reset. Scalar assertions + plain stubs only (no happy-dom
// DOM deep-diff).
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

const { createShareLinkCopyButton } = await import('../../src/js/suite/apps/plexisum/workspace/share-copy.js');

function reset() {
    toasts.length = 0;
    copies.length = 0;
    failCopy = false;
    globalThis.window.i18n.t = () => undefined;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

test('a successful copy confirms, acknowledges on the button, then resets it', async () => {
    reset();
    const button = createShareLinkCopyButton('https://x.test/suite/sum/share/7?p=view&e=7');
    assert.ok(button, 'the share link exposes a copy button');
    const original = button.textContent;

    button.dispatch('click');
    await tick();

    assert.equal(copies.length, 1, 'the link is written to the clipboard');
    assert.equal(toasts.length, 1, 'success is reported to the user');
    assert.equal(toasts[0].type, 'success');
    assert.notEqual(button.textContent, original, 'the button acknowledges the copy');

    await new Promise((resolve) => setTimeout(resolve, 1300));
    assert.equal(button.textContent, original, 'the button label is reset after the feedback window');
});

test('a failed copy reports an error and leaves no stale success state', async () => {
    reset();
    failCopy = true;
    const button = createShareLinkCopyButton('https://x.test/suite/sum/share/7?p=view&e=7');

    button.dispatch('click');
    await tick();

    assert.equal(toasts.length, 1, 'a rejected copy is reported, not silent');
    assert.equal(toasts[0].type, 'error');
    assert.equal(button.textContent, 'Copy link', 'no stale success label after a failure');
});

test('copy feedback strings are i18n-aware', async () => {
    reset();
    globalThis.window.i18n.t = (key) => (key === 'plexisum.share.copied' ? 'Lien copié' : undefined);
    const button = createShareLinkCopyButton('https://x.test/suite/sum/share/7?p=view&e=7');
    button.dispatch('click');
    await tick();

    assert.ok(
        toasts.some((t) => t.message === 'Lien copié'),
        'a translated success message is used when a catalog is installed',
    );
});

test('feedback state is scoped per button, not shared across renders/accounts', async () => {
    reset();
    const first = createShareLinkCopyButton('https://x.test/suite/sum/share/1');
    const second = createShareLinkCopyButton('https://x.test/suite/sum/share/2');

    first.dispatch('click');
    await tick();
    assert.notEqual(first.textContent, 'Copy link', 'the clicked button acknowledges the copy');
    assert.equal(second.textContent, 'Copy link', 'a freshly rendered button keeps the idle label');
});
