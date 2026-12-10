import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

// hide() resets mentionStart to -1, but the click that hides the dropdown via
// blur still reaches confirmSelection. That used to call substring(0, -1),
// which dropped the last typed character and appended the mention to the end
// of the message instead of replacing the typed query. These tests pin the
// guard and the before/after-cursor offsets.

const mentionsSrc = fs
  .readFileSync(new URL('../../src/js/mentions.js', import.meta.url), 'utf8')
  // The module's only import is a DOM helper; it is supplied below instead so
  // the rest can run as a plain script the way the browser loads it.
  .replace(/^import .*$(\n|$)/gm, '');

function loadMentions() {
  const window = new Window();
  const { document } = window;
  const AppState = {
    currentServer: null,
    currentChannel: null,
    currentUser: null,
    members: {},
    relationships: [],
    conversations: [],
    roles: {},
  };
  const getAuthenticatedMediaUrl = (url) => url || '';
  const quietConsole = { log() {}, warn() {}, error() {} };
  const dropdown = document.createElement('div');
  dropdown.id = 'mention-dropdown';
  document.body.appendChild(dropdown);

  const run = new Function(
    'window',
    'document',
    'AppState',
    'getAuthenticatedMediaUrl',
    'console',
    mentionsSrc,
  );
  run(window, document, AppState, getAuthenticatedMediaUrl, quietConsole);

  return {
    window,
    document,
    AppState,
    MentionAutocomplete: window.MentionAutocomplete,
    renderMentions: window.renderMentions,
  };
}

function makeInput(document, value, cursor = value.length) {
  const input = document.createElement('input');
  document.body.appendChild(input);
  input.value = value;
  input.setSelectionRange(cursor, cursor);
  return input;
}

function selectUser(MentionAutocomplete, mentionStart) {
  MentionAutocomplete.matches = [{ id: '42', username: 'alice' }];
  MentionAutocomplete.selectedIndex = 0;
  MentionAutocomplete.mentionStart = mentionStart;
}

test('a mention confirmed after the dropdown hid leaves the message untouched', () => {
  const { document, MentionAutocomplete } = loadMentions();
  const input = makeInput(document, 'hello @ali');
  selectUser(MentionAutocomplete, -1);

  MentionAutocomplete.confirmSelection(input);

  assert.equal(input.value, 'hello @ali');
});

test('a mentionStart past the end of the input is refused, not clamped', () => {
  const { document, MentionAutocomplete } = loadMentions();
  const input = makeInput(document, 'hello');
  selectUser(MentionAutocomplete, 99);

  MentionAutocomplete.confirmSelection(input);

  assert.equal(input.value, 'hello');
});

test('a mention replaces the typed query at its start offset', () => {
  const { document, MentionAutocomplete } = loadMentions();
  const input = makeInput(document, '@ali');
  selectUser(MentionAutocomplete, 0);

  MentionAutocomplete.confirmSelection(input);

  assert.equal(input.value, '<@42> ');
});

test('text after the cursor survives the insertion', () => {
  const { document, MentionAutocomplete } = loadMentions();
  const input = makeInput(document, 'hi @al there', 6);
  selectUser(MentionAutocomplete, 3);

  MentionAutocomplete.confirmSelection(input);

  assert.equal(input.value, 'hi <@42>  there');
});

test('moving the caret past the query does not let Enter splice out the text between', () => {
  const { document, MentionAutocomplete } = loadMentions();
  // The popup was computed for the @al query, then the user clicked at the
  // end of the message (no input event fires, so the list stays open).
  const input = makeInput(document, 'hi @al there', 12);
  selectUser(MentionAutocomplete, 3);

  MentionAutocomplete.confirmSelection(input);

  assert.equal(input.value, 'hi @al there',
    'the words between the mention and the new caret are not deleted');
});

test('moving the caret before the query does not prepend a duplicate mention', () => {
  const { document, MentionAutocomplete } = loadMentions();
  const input = makeInput(document, '@ali', 0);
  selectUser(MentionAutocomplete, 0);

  MentionAutocomplete.confirmSelection(input);

  assert.equal(input.value, '@ali', 'the typed query is left in place');
});

test('a forward selection over the query is replaced once, not duplicated', () => {
  const { document, MentionAutocomplete } = loadMentions();
  const input = makeInput(document, '@ali');
  input.setSelectionRange(0, 4);
  selectUser(MentionAutocomplete, 0);

  MentionAutocomplete.confirmSelection(input);

  assert.equal(input.value, '<@42> ');
});

test('renderMentions does not depend on a global escapeHtml helper', () => {
  const { renderMentions } = loadMentions();

  const html = renderMentions('hey <@42>');

  assert.match(html, /data-user-id="42"/);
});

test('renderMentions escapes through window.escapeHtml when it exists', () => {
  const { window, AppState, renderMentions } = loadMentions();
  AppState.currentServer = { id: '1' };
  AppState.members = { 1: [{ user_id: '42', username: '<img>' }] };
  window.escapeHtml = (value) => `esc:${value}`;

  const html = renderMentions('<@42>');

  assert.match(html, /esc:<img>/);
});
