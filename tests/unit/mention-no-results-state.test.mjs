// Regression: an @mention query with no matching members used to silently
// close the whole popup via MentionAutocomplete.hide(). The dropdown already
// has a styled "No users found" empty state (render() + .mention-empty CSS),
// but the normal input path never reached it, so a user typing "@zzzz" got no
// feedback at all. The popup must now display the empty state while leaving
// the suggestion list inactive (isVisible=false) so the composer still lets
// Enter/arrow keys through when there is nothing to select.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const mentionsSrc = fs
  .readFileSync(new URL('../../src/js/mentions.js', import.meta.url), 'utf8')
  // Imports are supplied as Function arguments below so the module body can
  // run as a plain script the way the browser loads it.
  .replace(/^import .*$(\n|$)/gm, '');

function loadMentions(members = []) {
  const window = new Window({ url: 'https://plexichat.example' });
  const { document } = window;
  const AppState = {
    currentServer: null,
    currentChannel: null,
    currentUser: { id: 'me' },
    members: {},
    relationships: [],
    conversations: [],
    roles: {},
  };
  const quietConsole = { log() {}, warn() {}, error() {} };
  // Synchronous timers make the debounced 60ms search deterministic.
  const syncSetTimeout = (fn) => { fn(); return 1; };
  const syncClearTimeout = () => {};
  const getMentionableUsersView = () => members;
  const invalidateMentionableUsers = () => {};

  const run = new Function(
    'window',
    'document',
    'AppState',
    'getAuthenticatedMediaUrl',
    'getMentionableUsersView',
    'invalidateMentionableUsers',
    'escapeHtml',
    'escapeAttribute',
    'sanitizeUrl',
    'console',
    'getAvatarColor',
    'setTimeout',
    'clearTimeout',
    mentionsSrc,
  );
  const identity = (v) => String(v ?? '');
  run(
    window,
    document,
    AppState,
    (url) => url || '',
    getMentionableUsersView,
    invalidateMentionableUsers,
    identity,
    identity,
    identity,
    quietConsole,
    () => 'hsl(0 0% 50%)',
    syncSetTimeout,
    syncClearTimeout,
  );

  const makeInput = (value) => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.value = value;
    input.setSelectionRange(value.length, value.length);
    input.getBoundingClientRect = () => ({
      left: 10, top: 10, right: 100, bottom: 30,
      width: 90, height: 20, x: 10, y: 10,
    });
    return input;
  };

  return {
    window,
    document,
    makeInput,
    MentionAutocomplete: window.MentionAutocomplete,
    handleMentionInput: window.handleMentionInput,
  };
}

test('an unmatched @mention query shows the "No users found" empty state', () => {
  const { document, makeInput, MentionAutocomplete, handleMentionInput } = loadMentions([]);
  const input = makeInput('hey @zzzz');

  handleMentionInput(input);

  const dropdown = document.getElementById('mention-autocomplete');
  assert.ok(dropdown, 'the dropdown is mounted rather than hidden away');
  assert.equal(dropdown.classList.contains('hidden'), false, 'the dropdown is visible');
  assert.match(dropdown.innerHTML, /No users found/, 'the empty state is rendered');
  assert.equal(MentionAutocomplete.matches.length, 0, 'still zero matches');
  assert.equal(MentionAutocomplete.isVisible, false, 'no active selection: Enter/arrows are not intercepted');
});

test('a matching query still shows selectable results, not the empty state', () => {
  const matches = [{ id: '42', username: 'alice' }];
  const { document, makeInput, MentionAutocomplete, handleMentionInput } = loadMentions(matches);
  const input = makeInput('hey @ali');

  handleMentionInput(input);

  const dropdown = document.getElementById('mention-autocomplete');
  assert.ok(dropdown, 'the dropdown is mounted');
  assert.equal(dropdown.querySelectorAll('.mention-item').length, 1, 'one selectable row');
  assert.equal(MentionAutocomplete.isVisible, true, 'the suggestion list is active');
  assert.equal(MentionAutocomplete.hasSelection(), true, 'there is a valid selection');
});
