/**
 * Visiting a channel must clear its unread badge locally once the server
 * acknowledges the read -- scalar/attribute assertions only, no DOM.
 *
 * selectChannel() used to fire-and-forget
 * `PlexiAPI.acknowledgeMessages(channelId).catch(...)`: on success it
 * cleared nothing locally (relied on the gateway ack echo passing
 * MessageState.handleMessageAck's gates -- messages loaded, read receipts
 * enabled), and a resolved `{error}` refusal was invisible to `.catch`.
 * The badge and tab-title total therefore stayed stale after a visit.
 * The fix mirrors "Mark as Read" (src/js/channels.js): bail on
 * `result.error`, otherwise delete the channel's count and repaint via
 * updateUnreadUI(), for the still-current channel only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readSource(relPath) {
  return fs.readFileSync(new URL(relPath, import.meta.url), 'utf8');
}

// Both selectChannel() copies carry the ack block: the live one in
// server-channels-menus.js and its twin in modules/servers/channels.js.
const COPIES = [
  '../../src/js/modules/servers/parts/server-channels-menus.js',
  '../../src/js/modules/servers/channels.js',
];

/** The ack-handling slice of one selectChannel copy. */
function ackSlice(source) {
  const marker = 'PlexiAPI.acknowledgeMessages(channelId)';
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'ack call site present');
  return source.slice(start, start + 1800);
}

for (const relPath of COPIES) {
  test(`selectChannel clears unread locally on ack success without clearing on refusal (${relPath})`, () => {
    const slice = ackSlice(readSource(relPath));

    // Success path is observed via .then, not catch-only.
    assert.equal(slice.includes('PlexiAPI.acknowledgeMessages(channelId).then(result =>'), true);
    assert.equal(slice.includes('acknowledgeMessages(channelId).catch('), false,
      'the old catch-only shape must be gone');

    // Refusals bail before any local clear.
    const bailAt = slice.indexOf('if (result && result.error)');
    const deleteAt = slice.indexOf('delete AppState.unreadCounts[String(channelId)]');
    assert.notEqual(bailAt, -1, 'resolved {error} refusals are handled');
    assert.notEqual(deleteAt, -1, 'successful ack deletes the local count');
    assert.ok(bailAt < deleteAt, 'error bail precedes the local clear');

    // A slow ack landing after the user moved on must not clear the
    // now-current channel's count.
    assert.equal(
      slice.includes('String(AppState.currentChannel?.id) === String(channelId)'), true);

    // The badge/tab-title repaint goes through the shared sweep that
    // removes badges for counts with no own entry.
    assert.equal(slice.includes('updateUnreadUI()'), true);
  });
}

test('the still-current guard wraps the clear, not the refusal bail', () => {
  for (const relPath of COPIES) {
    const slice = ackSlice(readSource(relPath));
    const guardAt = slice.indexOf('String(AppState.currentChannel?.id) === String(channelId)');
    const deleteAt = slice.indexOf('delete AppState.unreadCounts[String(channelId)]');
    assert.notEqual(guardAt, -1);
    assert.ok(guardAt < deleteAt, `${relPath}: clear is inside the still-current guard`);
  }
});
