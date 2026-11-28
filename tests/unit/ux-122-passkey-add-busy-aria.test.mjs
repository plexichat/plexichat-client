/**
 * UX-122 regression: the add-passkey form's async submit handler disabled the
 * submit button and painted a spinner plus "Registering..." while the WebAuthn
 * ceremony and registration POST were in flight, but never exposed aria-busy
 * on the button or its dialog region -- unlike its sibling async submit
 * handlers (delete account, report user, 2FA, profile status), which mark both
 * the control and the in-flight region busy and clear it on every exit path.
 *
 * Plain stubs; scalar / attribute assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function stubEl() {
    const attrs = Object.create(null);
    const classes = new Set();
    return {
        textContent: '',
        innerHTML: '',
        value: 'My security key',
        disabled: false,
        dataset: {},
        style: {},
        attrs,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) {
            return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
        },
        removeAttribute(k) { delete attrs[k]; },
        addEventListener() {},
        removeEventListener() {},
        focus() { this.focused = true; },
        classList: {
            add(c) { classes.add(c); },
            remove(c) { classes.delete(c); },
            contains(c) { return classes.has(c); },
        },
    };
}

const nodes = {
    'passkey-device-name': stubEl(),
    'add-passkey-error': stubEl(),
    'add-passkey-modal': stubEl(),
    'passkey-list': stubEl(),
};

globalThis.document = {
    body: stubEl(),
    activeElement: null,
    getElementById(id) { return nodes[id] || null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    createElement() { return stubEl(); },
    contains() { return false; },
};
globalThis.window = {
    renderSpinner: () => '<span class="spinner sm"></span>',
    showToast() {},
    addEventListener() {},
    removeEventListener() {},
    location: { origin: 'https://plexichat.example', href: 'https://plexichat.example/settings', reload() {} },
};

const credential = {
    id: 'credential-id',
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: 'public-key',
    response: {
        clientDataJSON: new Uint8Array([4]).buffer,
        attestationObject: new Uint8Array([5]).buffer,
    },
};
Object.defineProperty(globalThis, 'navigator', {
    value: { credentials: { create: async () => credential } },
    configurable: true,
    writable: true,
});

const { handleAddPasskey } = await import('../../src/js/settings/security/passkeys.js');
const { PlexiAPI } = await import('../../src/js/api.js');

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function formStub(button) {
    return {
        querySelector(selector) {
            return selector === 'button[type="submit"]' ? button : null;
        },
    };
}

/**
 * Drive the submit handler with a gated options request so the in-flight state
 * can be observed deterministically, then settle it the chosen way.
 */
async function exercise(settle) {
    const button = stubEl();
    const modal = nodes['add-passkey-modal'];
    const form = formStub(button);
    let resolveGate;
    let rejectGate;
    const gate = new Promise((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
    });
    const originalOptions = PlexiAPI.getPasskeyRegisterOptions;
    const originalRegister = PlexiAPI.registerPasskey;
    let calls = 0;
    PlexiAPI.getPasskeyRegisterOptions = () => { calls += 1; return gate; };
    PlexiAPI.registerPasskey = async () => ({});

    try {
        const pending = handleAddPasskey({
            preventDefault() {},
            target: form,
        });
        await tick();

        assert.equal(calls, 1, 'the registration request started');
        assert.equal(button.disabled, true, 'submit button visually disabled in flight');
        assert.match(button.innerHTML, /Registering/, 'visible busy label present');
        assert.equal(button.getAttribute('aria-busy'), 'true',
            'submit button reports busy to assistive tech in flight');
        assert.equal(modal.getAttribute('aria-busy'), 'true',
            'dialog region reports busy to assistive tech in flight');

        settle(resolveGate, rejectGate);
        await pending;

        assert.equal(button.disabled, false, 'button re-enabled after the request settles');
        assert.equal(button.getAttribute('aria-busy'), null, 'button busy state cleared after settle');
        assert.equal(modal.getAttribute('aria-busy'), null, 'dialog busy state cleared after settle');
        assert.equal(button.textContent, 'Continue', 'original label restored');
    } finally {
        PlexiAPI.getPasskeyRegisterOptions = originalOptions;
        PlexiAPI.registerPasskey = originalRegister;
    }
}

test('add-passkey submit exposes aria-busy in flight and clears it on a refused options request', async () => {
    await exercise((resolve) => resolve({ error: { message: 'refused' } }));
});

test('add-passkey submit clears aria-busy when the options request rejects', async () => {
    await exercise((_resolve, reject) => reject(new Error('offline')));
});

test('add-passkey submit clears aria-busy on the success path', async () => {
    await exercise((resolve) => resolve({
        challenge_id: 'cid',
        options: {
            challenge: 'YQ',
            user: { id: 'YQ', name: 'user' },
            rp: { id: 'plexichat.example' },
        },
    }));
});
