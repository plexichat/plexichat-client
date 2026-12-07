// A11Y regression: "+ Schedule a Message" is a click-opened editor form inside
// the Scheduled Messages dialog. The form was inserted into the DOM but focus
// stayed on the trigger button, so keyboard users could not reach the form or
// its Cancel control without a long Tab tour. Focus now lands on the first
// field when the form opens.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/features/scheduled.js', import.meta.url),
  'utf8',
);

test('scheduled-message editor form is click-opened and inserted into the dialog', () => {
  assert.ok(
    SRC.includes('id="create-scheduled-msg-btn"'),
    'click trigger button present in the dialog markup',
  );
  assert.ok(
    SRC.includes("modal.querySelector('#create-scheduled-msg-btn').addEventListener('click', () => {"),
    'click handler wires the trigger to the form entry point',
  );
  assert.ok(
    SRC.includes('export function showCreateScheduledMessageForm() {'),
    'form entry point present',
  );
  assert.ok(
    SRC.includes('list.parentElement.insertBefore(form, list);'),
    'form is inserted into the dialog DOM when opened',
  );
});

test('click-opened scheduled-message editor form moves focus into the form on open', () => {
  const openAt = SRC.indexOf('export function showCreateScheduledMessageForm() {');
  assert.ok(openAt !== -1, 'form entry point present');
  const openBlock = SRC.slice(openAt, openAt + 2600);
  assert.ok(
    /const contentInput = form\.querySelector\('#sched-msg-content'\);/.test(openBlock),
    'first form field is located',
  );
  assert.ok(
    /contentInput\?\.focus\?\.\(\);/.test(openBlock),
    'focus lands on the first field when the form opens',
  );
});
