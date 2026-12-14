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

// The five hides in handleChannelDelete ran bare, before the isolated
// closeThreadPanels call and the Welcome repaint below them. A throwing
// hide() (e.g. a picker whose lazy chunk half-loaded) aborted the handler
// after AppState.currentChannel was nulled, so every sibling popup, the
// thread drawer and the Welcome swap were skipped and the deleted
// channel's popups/panels floated over whatever was on screen. Each hide
// must be isolated, mirroring selectChannel / account-switch seams.
test('a throwing popup hide does not block sibling hides, thread close, or the Welcome repaint', () => {
  const names = ['MentionAutocomplete', 'SlashCommands', 'EmojiPicker', 'StickerPicker', 'ContextMenu'];
  for (const throwing of names) {
    const counts = {};
    for (const name of names) {
      counts[name] = 0;
      window[name] = {
        hide() {
          counts[name] += 1;
          if (name === throwing) throw new Error('boom');
        },
      };
    }
    let threadCloses = 0;
    window.closeThreadPanels = () => { threadCloses += 1; };
    window.document.body.innerHTML =
      '<div id="welcome-screen" class="hidden"></div>' +
      '<div id="messages-list"></div>' +
      '<div id="message-input-container"></div>' +
      '<h1 id="content-title"></h1>';
    harness({ id: 'c1' });

    window.handleChannelDelete({ id: 'c1', server_id: 's1' });

    assert.equal(AppState.currentChannel, null, `${throwing} throwing: deleted channel no longer current`);
    for (const name of names) {
      assert.equal(counts[name], 1, `${throwing} throwing: ${name} hide still attempted exactly once`);
    }
    assert.equal(threadCloses, 1, `${throwing} throwing: thread panels still closed`);
    assert.equal(window.document.getElementById('welcome-screen').classList.contains('hidden'), false,
      `${throwing} throwing: Welcome screen still shown`);
    assert.equal(window.document.getElementById('content-title').textContent, 'Welcome',
      `${throwing} throwing: title still repainted to Welcome`);
  }
  delete window.closeThreadPanels;
});

test('the personal-notes fallback dismisses both popups on its direct channel assignment', () => {
  const notesSrc = fs.readFileSync(
    new URL('../../src/js/friends/notes/index.js', import.meta.url), 'utf8',
  );

  const assignAt = notesSrc.indexOf("id: localNotesId,");
  assert.notEqual(assignAt, -1, 'fallback assigns the synthetic notes channel directly');

  // Accept both the plain and the optional call (`hide()` / `hide?.()`): the
  // fallback guards against a picker that never loaded.
  const mention = /window\.MentionAutocomplete\?\.hide\??\.\(\)/.exec(notesSrc);
  const slash = /window\.SlashCommands\?\.hide\??\.\(\)/.exec(notesSrc);
  assert.notEqual(mention, null, 'fallback hides the mention popup');
  assert.notEqual(slash, null, 'fallback hides the slash popup');
  assert.equal(mention.index > assignAt, true,
    'the mention dismissal follows the direct channel assignment');
  assert.equal(slash.index > mention.index, true,
    'the slash dismissal sits beside the mention dismissal, mirroring selectChannel');
});

// The user-initiated deleteChannel path reassigns AppState.currentChannel
// = null and repaints Welcome itself, bypassing selectChannel just like
// handleChannelDelete does, but it dismissed none of the body-level
// popups or thread panels: an open emoji/sticker picker, context menu or
// thread drawer bound to the deleted channel floated over Welcome until
// (unless) the gateway echo arrived. deleteChannel is module-private, so
// assert the seam statically: every dismissal is isolated in its own
// try/catch (a throwing hide must not abort the repaint), sits after the
// currentChannel=null assignment, and precedes the Welcome repaint.
test('deleteChannel dismisses all popups and thread panels before the Welcome repaint', () => {
  const channelsSrc = fs.readFileSync(
    new URL('../../src/js/channels.js', import.meta.url), 'utf8',
  );
  const start = channelsSrc.indexOf('function deleteChannel(');
  assert.notEqual(start, -1, 'deleteChannel exists');
  const brace = channelsSrc.indexOf('{', start);
  let depth = 0;
  let end = -1;
  for (let i = brace; i < channelsSrc.length; i++) {
    if (channelsSrc[i] === '{') depth++;
    else if (channelsSrc[i] === '}') {
      depth--;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  assert.notEqual(end, -1, 'deleteChannel body is terminated');
  const body = channelsSrc.slice(brace, end);

  const nullAt = body.indexOf('AppState.currentChannel = null;');
  assert.notEqual(nullAt, -1, 'deleting the open channel nulls currentChannel');
  const welcomeAt = body.indexOf("document.getElementById('welcome-screen')?.classList.remove('hidden')");
  assert.notEqual(welcomeAt, -1, 'Welcome repaint present');
  assert.equal(welcomeAt > nullAt, true, 'repaint follows the assignment');

  for (const name of ['MentionAutocomplete', 'SlashCommands', 'EmojiPicker', 'StickerPicker', 'ContextMenu']) {
    const isolated = new RegExp(`try \\{ window\\.${name}\\?\\.hide\\(\\); \\} catch`);
    const match = isolated.exec(body);
    assert.notEqual(match, null, `${name} hide is isolated in its own try/catch`);
    assert.equal(match.index > nullAt, true, `${name} dismissal follows the assignment`);
    assert.equal(match.index < welcomeAt, true, `${name} dismissal precedes the Welcome repaint`);
  }
  const thread = /try \{ window\.closeThreadPanels\?\.\(\); \} catch/.exec(body);
  assert.notEqual(thread, null, 'thread panels close is isolated in its own try/catch');
  assert.equal(thread.index > nullAt, true, 'thread close follows the assignment');
  assert.equal(thread.index < welcomeAt, true, 'thread close precedes the Welcome repaint');

  // No bare hide may remain in the function: exactly the five isolated ones.
  assert.equal((body.match(/\.hide\(\)/g) || []).length, 5,
    'every hide() in deleteChannel is one of the five isolated dismissals');
});
