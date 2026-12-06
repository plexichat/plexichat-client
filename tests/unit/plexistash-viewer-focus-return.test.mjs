/**
 * Keyboard-access regression: the PlexiStash file/image/gallery viewer moves
 * focus into the dialog on open, traps Tab, labels its close control and closes
 * on Escape -- but dismissal removed the focused node with the overlay, so
 * activeElement fell back to <body>. The opener must get focus back on every
 * close path. Plain stubs, scalar/attribute assertions only -- no happy-dom
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function stubDocument(activeElement) {
    return {
        activeElement,
        body: { nodeName: 'BODY' },
        contains(node) { return node === activeElement || node === this.body; },
    };
}

function openerStub() {
    const calls = { focus: 0, inert: false, hidden: false };
    return {
        calls,
        focus() { calls.focus += 1; },
        hasAttribute(name) { return name === 'inert' && calls.inert; },
        getAttribute(name) {
            return name === 'aria-hidden' && calls.hidden ? 'true' : null;
        },
    };
}

// focus-trap.js has no imports and reads `document` only inside functions, so
// plain stubs are enough; no happy-dom Window is created.
const opener = openerStub();
globalThis.document = stubDocument(opener);
const { captureFocusReturn } = await import(
    '../../src/js/suite/apps/plexistash/focus-trap.js'
);

test('captureFocusReturn hands focus back to the opener once, idempotently', () => {
    const restore = captureFocusReturn();
    restore();
    assert.equal(opener.calls.focus, 1, 'the opener receives focus back on close');
    restore();
    assert.equal(opener.calls.focus, 1, 'restore is idempotent across repeated close calls');
});

test('captureFocusReturn refuses a detached or hidden opener', () => {
    const detached = openerStub();
    globalThis.document = stubDocument(detached);
    globalThis.document.contains = () => false;
    captureFocusReturn()();
    assert.equal(detached.calls.focus, 0, 'a detached opener is not focused');

    const hidden = openerStub();
    hidden.calls.hidden = true;
    globalThis.document = stubDocument(hidden);
    captureFocusReturn()();
    assert.equal(hidden.calls.focus, 0, 'an aria-hidden opener is not focused');
});

test('captureFocusReturn tolerates no active element and body focus', () => {
    globalThis.document = stubDocument(null);
    assert.equal(typeof captureFocusReturn(), 'function');
    captureFocusReturn()(); // must not throw

    const body = { nodeName: 'BODY', focus() { throw new Error('body focused'); } };
    globalThis.document = stubDocument(body);
    globalThis.document.body = body;
    captureFocusReturn()(); // body is skipped, no throw
});

test('viewer captures the opener before moving focus in and restores it on close', () => {
    const src = readFileSync(
        path.join(ROOT, 'src/js/suite/apps/plexistash/viewer.js'), 'utf8');
    assert.match(src, /import\s*\{[^}]*captureFocusReturn[^}]*\}/,
        'viewer imports the focus-return helper');
    const captureIdx = src.indexOf('const restoreFocus = captureFocusReturn();');
    const focusIdx = src.indexOf('closeButton.focus();');
    assert.ok(captureIdx >= 0, 'viewer captures the opener');
    assert.ok(focusIdx > captureIdx, 'opener captured before focus moves into dialog');
    const closeBody = src.slice(src.indexOf('function close()'),
        src.indexOf('function onKeydown('));
    assert.match(closeBody, /restoreFocus\(\)/, 'close() restores opener focus');
});

test('Escape routes through close() so focus is restored', () => {
    const src = readFileSync(
        path.join(ROOT, 'src/js/suite/apps/plexistash/viewer.js'), 'utf8');
    const start = src.indexOf("if (event.key === 'Escape')");
    const end = src.indexOf('const target = event.target', start);
    assert.ok(start >= 0 && end > start, 'Escape branch located');
    assert.match(src.slice(start, end), /close\(\)/,
        'Escape closes via close(), which restores opener focus');
});
