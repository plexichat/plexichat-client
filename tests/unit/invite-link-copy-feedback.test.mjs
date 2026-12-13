// Bounded regression for the invite-link "Copy" affordance in the Invite
// Friends modal. Like the PlexiStash/PlexiSum share buttons, a user-facing
// copy action must acknowledge on the button, report the real outcome, and
// reset its label without leaking a timer across renders/account switches.
// Scalar assertions + plain stubs only (no happy-dom DOM deep-diff).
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
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.children.push(node); return node; }
    select() {}
    remove() {}
    dispatch(type) { (this.listeners[type] || []).forEach((fn) => fn()); }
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

const { wireInviteCopy } = await import('../../src/js/app/invite-copy.js');

function reset() {
    toasts.length = 0;
    copies.length = 0;
    failCopy = false;
    globalThis.window.i18n.t = () => undefined;
}
function makePair(url) {
    const input = new El('input');
    input.value = url;
    const button = new El('button');
    button.textContent = 'Copy';
    return { input, button };
}
// Flush the clipboard promise chain (microtasks) without advancing timers.
const flush = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

test('a successful copy confirms, acknowledges on the button, then resets it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const { input, button } = makePair('https://x.test/invite/abc');
    wireInviteCopy(button, input);

    button.dispatch('click');
    await flush();

    assert.equal(copies.length, 1, 'the invite link is written to the clipboard');
    assert.equal(copies[0], 'https://x.test/invite/abc');
    assert.equal(toasts.length, 1, 'success is reported to the user');
    assert.equal(toasts[0].type, 'success');
    assert.notEqual(button.textContent, 'Copy', 'the button acknowledges the copy');

    t.mock.timers.tick(1200);
    assert.equal(button.textContent, 'Copy', 'the button label resets after the feedback window');
});

test('a failed copy reports an error and leaves no stale success state', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    failCopy = true;
    const { input, button } = makePair('https://x.test/invite/abc');
    wireInviteCopy(button, input);

    button.dispatch('click');
    await flush();

    assert.equal(toasts.length, 1, 'a rejected copy is reported, not silent');
    assert.equal(toasts[0].type, 'error');
    assert.equal(button.textContent, 'Copy', 'no stale success label after a failure');
});

test('copy feedback strings are i18n-aware', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    globalThis.window.i18n.t = (key) => (key === 'invite.copy.copied' ? 'Lien copié' : undefined);
    const { input, button } = makePair('https://x.test/invite/abc');
    wireInviteCopy(button, input);

    button.dispatch('click');
    await flush();

    assert.ok(
        toasts.some((t) => t.message === 'Lien copié'),
        'a translated success message is used when a catalog is installed',
    );
});

test('feedback state is scoped per button, not shared across renders/accounts', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const first = makePair('https://x.test/invite/1');
    const second = makePair('https://x.test/invite/2');
    wireInviteCopy(first.button, first.input);
    wireInviteCopy(second.button, second.input);

    first.button.dispatch('click');
    await flush();

    assert.notEqual(first.button.textContent, 'Copy', 'the clicked button acknowledges the copy');
    assert.equal(second.button.textContent, 'Copy', 'a freshly wired button keeps the idle label');
});

test('the inline label flip is announced via a polite live region', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const { input, button } = makePair('https://x.test/invite/abc');
    wireInviteCopy(button, input);

    assert.equal(button.getAttribute('aria-live'), 'polite', 'label changes are announced politely');
    assert.equal(button.getAttribute('aria-atomic'), 'true', 'the whole new label is announced');

    button.dispatch('click');
    await flush();

    assert.equal(button.textContent, 'Copied!', 'the announced label is the confirmation text');
});
