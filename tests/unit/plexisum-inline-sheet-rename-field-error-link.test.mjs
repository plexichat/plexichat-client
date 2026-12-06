// Regression: the inline sheet-rename editor reported an empty name only as a
// toast: the field was never flagged, no message was linked to it, and focus
// was pulled back to the tab. The shared form-field-errors helper now ties the
// visible error to the input, announces + focuses it and clears on correction.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
const toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };

const { beginInlineSheetRename } = await import(
    '../../src/js/suite/apps/plexisum/workspace/panels-views.js'
);

function makeCtx() {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const sheets = [{ id: 1, name: 'Sheet1' }];
    const tab = document.createElement('button');
    tab.className = 'plexisum-sheet-tab';
    tab.textContent = 'Sheet1';
    root.appendChild(tab);
    const api = { setStatus() {}, renderSheetTabs() {}, showPrompt: async () => null };
    return { ctx: { root, api, state: { workbookId: '1', sheets } }, root, tab };
}
function key(el, name) {
    el.dispatchEvent(new win.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
}

test('empty rename: linked, announced, focused inline error instead of toast-only', async () => {
    toasts.length = 0;
    const c = makeCtx();
    const pending = beginInlineSheetRename(c.ctx, c.ctx.state.sheets[0], {
        rename: async () => ({ error: { message: 'denied' } }),
    });
    const input = c.root.querySelector('.plexisum-inline-rename');
    const error = c.root.querySelector('.plexisum-inline-rename-error');
    assert.ok(error, 'inline error node rendered');
    assert.equal(error.getAttribute('role'), 'alert', 'error is an announced alert');
    input.value = '   ';
    key(input, 'Enter');
    assert.match(error.textContent, /cannot be empty/i, 'message says what to fix');
    assert.equal(input.getAttribute('aria-invalid'), 'true', 'offending field flagged invalid');
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), true, 'aria-describedby links the error');
    assert.equal(document.activeElement === input, true, 'focus moves to the failing field');
    assert.ok(c.root.querySelector('.plexisum-inline-rename'), 'editor stays open for correction');
    key(input, 'Escape');
    assert.equal(await pending, false);
});

test('correcting the name clears flag, link and message before commit', async () => {
    const c = makeCtx();
    const committed = [];
    const pending = beginInlineSheetRename(c.ctx, c.ctx.state.sheets[0], {
        rename: async (wb, id, name) => { committed.push(name); return {}; },
    });
    const input = c.root.querySelector('.plexisum-inline-rename');
    const error = c.root.querySelector('.plexisum-inline-rename-error');
    input.value = '';
    key(input, 'Enter');
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    input.value = 'Revenue';
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(error.textContent, '', 'inline error cleared on correction');
    assert.equal(input.hasAttribute('aria-invalid'), false, 'aria-invalid removed');
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), false, 'link removed on correction');
    key(input, 'Enter');
    assert.equal(await pending, true);
    assert.deepEqual(committed, ['Revenue']);
});
