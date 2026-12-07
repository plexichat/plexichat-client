// Regression: the PDF preview dialog toggled `.hidden` directly instead of
// joining the shared openModal/closeModal stack. Escape did not dismiss it,
// Tab walked into the page behind the overlay, the background was never inert,
// and the header close button had no accessible name. It now routes through
// the shared stack; the local Escape fallback defers to the central handler
// once setupModalCloseHandlers() has run (exactly like f18015af).
//
// Assertions are scalar / boolean only -- no happy-dom object is deep-diffed.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;
globalThis.localStorage = window.localStorage;

// Blob URLs are synthetic here; the dialog only ever revokes a URL it stored.
globalThis.URL.revokeObjectURL = () => {};
window.URL.revokeObjectURL = () => {};

globalThis.AppState = {
  currentChannel: { id: 'chan-1' },
  currentUser: { id: 'user-1' },
  currentServer: { id: 'server-1' },
};
window.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
  fetchMediaSecure: async () => ({ url: 'blob:https://plexichat.example/report.pdf' }),
};
window.PlexiAPI = globalThis.PlexiAPI;

const { closeModal, setupModalCloseHandlers } = await import('../../src/js/ui/modal.js');
await import('../../src/js/modules/messages/message-ui.js');
const MessageUI = window.MessageUI;

setupModalCloseHandlers();

const MODAL_ID = 'pdf-preview-modal';

function opener() {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Open PDF';
  document.body.appendChild(button);
  button.focus();
  return button;
}

function keydown(key, options = {}) {
  const event = new window.KeyboardEvent('keydown', {
    key, bubbles: true, cancelable: true, ...options,
  });
  (document.activeElement || document.body).dispatchEvent(event);
  return event;
}

function openPdf() {
  MessageUI.openPdfPreview('/api/files/report.pdf', 'report.pdf');
  const modal = document.getElementById(MODAL_ID);
  assert.ok(modal, 'PDF preview modal exists');
  assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
  return modal;
}

afterEach(() => {
  closeModal(MODAL_ID);
  document.querySelectorAll('button[type="button"]').forEach((b) => b.remove());
});

test('PDF preview dialog is named by its visible heading', () => {
  opener();
  const modal = openPdf();
  assert.equal(modal.getAttribute('aria-labelledby'), 'pdf-preview-title');
  const heading = document.getElementById('pdf-preview-title');
  assert.ok(heading, 'aria-labelledby target is rendered');
  assert.equal(heading.tagName.toLowerCase(), 'h2');
  assert.equal(heading.textContent, 'report.pdf');
});

test('PDF preview is wired into the shared modal stack', () => {
  const src = readFileSync(
    new URL('../../src/js/modules/messages/message-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(
    src,
    /import \{ openModal, closeModal \} from ['"]\.\.\/\.\.\/ui\/modal\.js['"]/,
    'message-ui.js imports the shared helpers',
  );
  assert.match(src, /openModal\(['"]pdf-preview-modal['"]\)/, 'opens via openModal');
  assert.match(src, /closeModal\(['"]pdf-preview-modal['"]\)/, 'closes via closeModal');
  assert.match(
    src,
    /document\.documentElement\.dataset\.modalCloseHandlersBound === ['"]true['"]/,
    'local Escape fallback is guarded like the feature dialogs',
  );
});

test('opening the PDF preview moves focus in and names the close button', () => {
  opener();
  const modal = openPdf();
  assert.equal(modal.getAttribute('role'), 'dialog', 'stack sets the dialog role');
  assert.equal(modal.getAttribute('aria-modal'), 'true', 'stack marks the dialog modal');
  assert.equal(modal.contains(document.activeElement), true, 'focus moves into the dialog');

  const closeBtn = modal.querySelector('.modal-header [data-close]');
  assert.ok(closeBtn, 'header exposes a close control');
  assert.equal(closeBtn.getAttribute('aria-label'), 'Close PDF preview', 'close button is named');

  // The iframe title / sandbox / heading fixes from f129a85a survive.
  const iframe = modal.querySelector('#pdf-preview-iframe');
  assert.equal(iframe.getAttribute('sandbox'), '', 'iframe stays least-privilege sandboxed');
  assert.match(iframe.getAttribute('title') || '', /^PDF/, 'iframe keeps a descriptive title');
  assert.equal(modal.querySelector('#pdf-preview-title').textContent, 'report.pdf', 'heading names the document');
});

test('Escape dismisses the PDF preview and restores opener focus', () => {
  const trigger = opener();
  const modal = openPdf();
  keydown('Escape');
  assert.equal(modal.classList.contains('hidden'), true, 'Escape dismisses the dialog');
  assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('Tab is contained inside the PDF preview', () => {
  opener();
  const modal = openPdf();
  const controls = Array.from(modal.querySelectorAll('button:not([disabled]), a[href]'));
  assert.ok(controls.length >= 2, 'dialog exposes multiple focusable controls');

  const last = controls[controls.length - 1];
  last.focus();
  const wrapped = keydown('Tab');
  assert.equal(wrapped.defaultPrevented, true, 'Tab is trapped inside the dialog');
  assert.equal(document.activeElement === controls[0], true, 'Tab wraps to the first control');

  const back = keydown('Tab', { shiftKey: true });
  assert.equal(back.defaultPrevented, true, 'Shift+Tab is trapped too');
  assert.equal(document.activeElement === last, true, 'Shift+Tab wraps back to the last control');
});

test('background is inert while the PDF preview is open', () => {
  const trigger = opener();
  const modal = openPdf();
  assert.equal(trigger.hasAttribute('inert'), true, 'outside controls are inert');
  assert.equal(trigger.getAttribute('aria-hidden'), 'true', 'outside controls hidden from AT');
  assert.equal(modal.hasAttribute('inert'), false, 'the dialog itself is not inert');

  keydown('Escape');
  assert.equal(trigger.hasAttribute('inert'), false, 'inert is removed on close');
  assert.equal(trigger.getAttribute('aria-hidden'), null, 'aria-hidden is removed on close');
});

test('overlay and named close button dismiss through the shared stack', () => {
  const trigger = opener();
  const modal = openPdf();

  modal.querySelector('.modal-header [data-close]').click();
  assert.equal(modal.classList.contains('hidden'), true, 'header button closes');
  assert.equal(document.activeElement === trigger, true, 'focus restored on button close');

  openPdf();
  modal.querySelector('.modal-overlay').click();
  assert.equal(modal.classList.contains('hidden'), true, 'overlay closes');
  assert.equal(document.activeElement === trigger, true, 'focus restored on overlay close');
});
