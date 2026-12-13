// A11Y regression: the "Report Message" context-menu action opens a dialog
// appended to document.body, far from the message row in tab order. Focus used
// to stay on the trigger, so keyboard users could not reach the form or dismiss
// the dialog without a long Tab tour. The dialog now moves focus to its first
// control on open.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/modules/messages/message-actions.js', import.meta.url),
  'utf8',
);

test('Report Message dialog is a click-opened, body-appended surface', () => {
  assert.ok(
    SRC.includes('handler: () => this.showReportMessageModal(message)'),
    'message context menu opens the dialog by click',
  );
  assert.ok(SRC.includes('showReportMessageModal(message) {'), 'dialog entry point present');
  assert.ok(SRC.includes('document.body.appendChild(modal);'), 'dialog appended to body');
  assert.ok(SRC.includes('modal.querySelectorAll("[data-close]")'), 'dialog has dismiss controls');
});

test('click-opened Report Message dialog moves focus into the dialog on open', () => {
  const openAt = SRC.indexOf(
    'document.getElementById("submit-msg-report-btn").onclick = () => this.submitMessageReport(modal);',
  );
  assert.ok(openAt !== -1, 'report dialog open/submit wiring present');
  const openBlock = SRC.slice(openAt, openAt + 900);
  assert.ok(/openModal\("report-message-modal"\);/.test(openBlock), 'dialog joins the shared modal stack');
  assert.ok(
    /modal\.querySelector\("#report-msg-category"\)\?\.focus\?\.\(\);/.test(openBlock),
    'focus lands on the first control when the dialog opens',
  );
});
