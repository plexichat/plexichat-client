/**
 * Regression: suggestion popups survived deletion of the open channel.
 *
 * selectChannel dismisses the @mention and slash popups on a real channel
 * change (and their hide() cancels the pending 60ms mention debounce and
 * the 150ms blur dismissal). But handleChannelDelete reassigns
 * AppState.currentChannel = null and swaps to the Welcome screen without
 * going through selectChannel, and never hid either popup: a mention
 * debounce armed in the deleted channel fired afterwards and resurrected
 * the body-appended dropdown over Welcome with the deleted channel's
 * roster, while the slash popup kept isVisible/results so Enter could
 * confirm a stale command. The personal-notes fallback assigns its
 * synthetic channel directly too, with the same hole.
 *
 * Functional test drives the real handleChannelDelete with hide() spies;
 * scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.renderChannelList = () => {};

await import('../../src/js/channels.js');

let mentionHides = 0;
let slashHides = 0;
window.MentionAutocomplete = { hide() { mentionHides += 1; } };
window.SlashCommands = { hide() { slashHides += 1; } };

window.document.body.innerHTML =
  '<div id="welcome-screen" class="hidden"></div>' +
  '<div id="messages-list"></div>' +
  '<div id="message-input-container"></div>' +
  '<h1 id="content-title"></h1>';

function harness(currentChannel) {
  mentionHides = 0;
  slashHides = 0;
  globalThis.AppState = {
    channels: { s1: [{ id: 'c1' }, { id: 'c2' }] },
    currentServer: { id: 's1' },
    currentChannel,
  };
}

test('deleting the open channel dismisses both suggestion popups', () => {
  harness({ id: 'c1' });

  window.handleChannelDelete({ id: 'c1', server_id: 's1' });

  assert.equal(AppState.currentChannel, null, 'the deleted channel is no longer current');
  assert.equal(mentionHides, 1,
    'mention popup hidden so its pending debounce cannot resurrect it over Welcome');
  assert.equal(slashHides, 1,
    'slash popup hidden so its results/aria-expanded cannot survive into Welcome');
  assert.equal(window.document.getElementById('content-title').textContent, 'Welcome');
});

test('deleting a channel that is not open leaves the popups alone', () => {
  harness({ id: 'c2' });

  window.handleChannelDelete({ id: 'c1', server_id: 's1' });

  assert.equal(AppState.currentChannel?.id, 'c2', 'the open channel is untouched');
  assert.equal(mentionHides, 0, 'an open mention popup in the current channel stays open');
  assert.equal(slashHides, 0, 'an open slash popup in the current channel stays open');
});

test('the personal-notes fallback dismisses both popups on its direct channel assignment', () => {
  const notesSrc = fs.readFileSync(
    new URL('../../src/js/friends/notes/index.js', import.meta.url), 'utf8',
  );

  const assignAt = notesSrc.indexOf("id: localNotesId,");
  assert.notEqual(assignAt, -1, 'fallback assigns the synthetic notes channel directly');

  const mentionHideAt = notesSrc.indexOf('window.MentionAutocomplete?.hide()', assignAt);
  const slashHideAt = notesSrc.indexOf('window.SlashCommands?.hide()', assignAt);
  assert.notEqual(mentionHideAt, -1, 'fallback hides the mention popup');
  assert.notEqual(slashHideAt, -1, 'fallback hides the slash popup');
  assert.equal(slashHideAt > mentionHideAt, true,
    'the slash dismissal sits beside the mention dismissal, mirroring selectChannel');
});
