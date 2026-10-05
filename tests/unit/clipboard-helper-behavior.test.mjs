import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// `window` / `navigator` are accessor-only on globalThis in some realms, so
// define them rather than assigning.
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;

const { copyToClipboard } = await import('../../src/js/ui/clipboard.js');

function setNavigator(clipboard) {
    try {
        Object.defineProperty(globalThis, 'navigator', {
            value: { clipboard },
            writable: true,
            configurable: true,
        });
    } catch {
        // Not every realm allows redefining the builtin; the tests below only
        // need the clipboard surface.
    }
}

function captureToasts() {
    const toasts = [];
    win.showToast = (message, type) => toasts.push([message, type]);
    return toasts;
}

async function withExecCommand(result, fn) {
    const original = win.document.execCommand;
    win.document.execCommand = () => result;
    try {
        await fn();
    } finally {
        win.document.execCommand = original;
    }
}

test('reports success through the async clipboard API', async () => {
    const toasts = captureToasts();
    setNavigator({ writeText: async () => {} });
    assert.equal(await copyToClipboard('text', 'Copied'), true);
    assert.deepEqual(toasts, [['Copied', 'success']]);
});

test('falls back to execCommand when the async API rejects', async () => {
    const toasts = captureToasts();
    setNavigator({
        writeText: async () => {
            throw new Error('insecure origin');
        },
    });
    await withExecCommand(true, async () => {
        assert.equal(await copyToClipboard('text', 'Copied'), true);
    });
    assert.deepEqual(toasts, [['Copied', 'success']]);
});

test('uses the legacy fallback when the async clipboard API is absent', async () => {
    const toasts = captureToasts();
    setNavigator(undefined);
    await withExecCommand(true, async () => {
        assert.equal(await copyToClipboard('text', 'Copied'), true);
    });
    assert.deepEqual(toasts, [['Copied', 'success']]);
});

test('reports the caller error message when both paths fail', async () => {
    const toasts = captureToasts();
    setNavigator({
        writeText: async () => {
            throw new Error('insecure origin');
        },
    });
    await withExecCommand(false, async () => {
        assert.equal(await copyToClipboard('text', 'Copied', 'Copy blocked'), false);
    });
    assert.deepEqual(toasts, [['Copy blocked', 'error']]);
});

test('stays silent on success when no success message is given', async () => {
    const toasts = captureToasts();
    setNavigator({ writeText: async () => {} });
    assert.equal(await copyToClipboard('text'), true);
    assert.deepEqual(toasts, []);
});
