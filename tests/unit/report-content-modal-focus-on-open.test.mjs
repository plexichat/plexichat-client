// A11Y regression: the "Report Attachment" action in the message context menu
// opens a Report Content dialog appended to document.body, far from the
// message row in tab order. Focus used to stay on the trigger, so keyboard
// users could not reach the form or dismiss the dialog without a long Tab
// tour. The dialog now moves focus to its first control on open.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/modules/messages/message-ui.js', import.meta.url),
  'utf8',
);

test('Report Content dialog is a click-opened, body-appended surface', () => {
  assert.ok(
    SRC.includes('showReportContentModal(message, preselectedAttachmentIndex = null) {'),
    'dialog entry point present',
  );
  assert.ok(
    SRC.includes('showReportImageModal(message, attachmentIndex) { this.showReportContentModal(message, attachmentIndex); }'),
    'an attachment action opens the dialog',
  );
  assert.ok(SRC.includes('document.body.appendChild(modal);'), 'dialog appended to body');
  assert.ok(SRC.includes('modal.querySelectorAll("[data-close]")'), 'dialog has dismiss controls');
});

test('click-opened Report Content dialog moves focus into the dialog on open', () => {
  const openAt = SRC.indexOf(
    'document.getElementById("submit-report-btn").onclick = () => this.submitContentReport(modal, message);',
  );
  assert.ok(openAt !== -1, 'report dialog open/submit wiring present');
  const openBlock = SRC.slice(openAt, openAt + 900);
  assert.ok(/modal\.classList\.remove\("hidden"\);/.test(openBlock), 'dialog unhide site present');
  assert.ok(
    /modal\.querySelector\("#report-attachment"\)\?\.focus\?\.\(\);/.test(openBlock),
    'focus lands on the first control when the dialog opens',
  );
});
