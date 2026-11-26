import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { PlexiAPI } = await import('../../src/js/api.js');
const { handleStatusSubmit, handlePresenceSubmit } = await import(
    new URL('../../src/js/settings/profile/status.js', import.meta.url)
);

function harness(label = 'Save') {
    const button = {
        disabled: false,
        textContent: label,
        attrs: Object.create(null),
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
        removeAttribute(k) { delete this.attrs[k]; },
    };
    const form = {
        attrs: Object.create(null),
        querySelector: () => button,
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
        removeAttribute(k) { delete this.attrs[k]; },
    };
    const fields = {
        'custom-status': { value: 'heads down' },
        'custom-emoji': { value: '' },
        'presence-status': { value: 'dnd' },
    };
    const prevDocument = globalThis.document;
    const prevWindow = globalThis.window;
    globalThis.document = { getElementById: (id) => fields[id] ?? null };
    globalThis.window = { showToast: () => {} };
    return {
        button,
        form,
        restore() {
            globalThis.document = prevDocument;
            globalThis.window = prevWindow;
        },
    };
}

async function exercise(handler, fail) {
    const h = harness();
    let calls = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const original = PlexiAPI.updatePresence;
    PlexiAPI.updatePresence = () => { calls++; return gate; };
    try {
        const pending = handler({ target: h.form, preventDefault() {} });
        await Promise.resolve();

        assert.equal(calls, 1, 'one network request started');
        assert.equal(h.button.disabled, true, 'submit button disabled in flight');
        assert.equal(h.button.getAttribute('aria-busy'), 'true', 'button aria-busy in flight');
        assert.equal(h.form.getAttribute('aria-busy'), 'true', 'form aria-busy in flight');
        assert.match(h.button.textContent, /Saving/, 'visible busy label');

        // Enter in a field dispatches submit even while the button is disabled.
        await handler({ target: h.form, preventDefault() {} });
        assert.equal(calls, 1, 're-entrant submit ignored while in flight');

        release(fail ? Promise.reject(new Error('offline')) : {});
        await pending;

        assert.equal(h.button.disabled, false, 'button re-enabled after settle');
        assert.equal(h.button.getAttribute('aria-busy'), null, 'button aria-busy cleared');
        assert.equal(h.form.getAttribute('aria-busy'), null, 'form aria-busy cleared');
        assert.equal(h.button.textContent, 'Save', 'original label restored');
    } finally {
        PlexiAPI.updatePresence = original;
        h.restore();
    }
}

test('status submit exposes busy state, ignores re-entry, restores on success', async () => {
    await exercise(handleStatusSubmit, false);
});

test('status submit clears busy state on network failure', async () => {
    await exercise(handleStatusSubmit, true);
});

test('presence submit exposes busy state, ignores re-entry, restores on success', async () => {
    await exercise(handlePresenceSubmit, false);
});

test('presence submit clears busy state on network failure', async () => {
    await exercise(handlePresenceSubmit, true);
});

test('report submit handler fences re-entry and clears busy in finally', () => {
    const src = readFileSync(
        new URL('../../src/js/features/reports.js', import.meta.url),
        'utf8'
    );
    const at = src.indexOf("addEventListener('submit', async (e) => {");
    assert.notEqual(at, -1, 'report submit listener exists');
    const handler = src.slice(at);
    assert.match(handler, /if \(submitBtn\?\.disabled\) return/);
    assert.match(handler, /submitBtn\.setAttribute\('aria-busy', 'true'\)/);
    assert.match(handler, /form\?\.setAttribute\?\.\('aria-busy', 'true'\)/);
    assert.match(handler, /textContent = 'Sending…'/);
    assert.match(handler, /catch \(err\)/);
    assert.match(handler, /finally \{/);
    assert.match(handler, /form\?\.removeAttribute\?\.\('aria-busy'\)/);
    assert.match(handler, /submitBtn\.removeAttribute\('aria-busy'\)/);
});
