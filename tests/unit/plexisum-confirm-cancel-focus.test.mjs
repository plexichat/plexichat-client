import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
window.showToast = () => {};
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { clipboard: { writeText: async () => {} } },
});
globalThis.fetch = async () => ({
  status: 200,
  ok: true,
  headers: { get: () => null },
  json: async () => ({ items: [] }),
});

const { showConfirm } = await import('../../src/js/suite/apps/plexisum/workspace/panels.js');

function makeCtx() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  return { root };
}

function key(el, name) {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
}

test('destructive confirm states impact, focuses Cancel, and restores focus on cancel', async () => {
  const ctx = makeCtx();
  const trigger = document.createElement('button');
  trigger.textContent = 'Revoke link';
  ctx.root.appendChild(trigger);
  trigger.focus();

  const promise = showConfirm(ctx, {
    title: 'Revoke link?',
    message: 'Anyone using this link will lose access immediately.',
    confirmLabel: 'Revoke',
    danger: true,
  });

  const view = ctx.root.querySelector('.plexisum-dialog-confirm');
  assert.ok(view, 'confirm dialog rendered');
  assert.match(view.textContent, /lose access immediately/, 'concrete impact is stated');

  const buttons = view.querySelectorAll('.plexisum-dialog-actions button');
  assert.equal(buttons.length, 2);
  const cancel = buttons[0];
  const confirm = buttons[1];
  assert.equal(cancel.textContent, 'Cancel');
  assert.equal(confirm.getText ? '' : confirm.textContent, 'Revoke');
  assert.ok(document.activeElement === cancel, 'Cancel holds initial focus');
  assert.ok(document.activeElement !== confirm, 'destructive button is not the default focus');

  cancel.click();
  assert.equal(await promise, false);
  assert.ok(document.activeElement === trigger, 'focus returns to the trigger on cancel');
});

test('Escape cancels a destructive confirm and resolves false', async () => {
  const ctx = makeCtx();
  const trigger = document.createElement('button');
  ctx.root.appendChild(trigger);
  trigger.focus();
  const promise = showConfirm(ctx, {
    title: 'Revoke link?',
    message: 'Anyone using this link will lose access immediately.',
    confirmLabel: 'Revoke',
    danger: true,
  });
  const view = ctx.root.querySelector('.plexisum-dialog-confirm');
  key(view, 'Escape');
  assert.equal(await promise, false);
  assert.ok(document.activeElement === trigger, 'focus returns to the trigger on Escape');
});
