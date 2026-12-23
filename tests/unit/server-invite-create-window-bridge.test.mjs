/**
 * UX regression: the server menu's "Invite People" item and the Invite modal's
 * Expires After / Max Uses change handlers reach createServerInvite through
 * window.createServerInvite, but the server-parts refactor switched those call
 * sites to the global without ever installing it (the channel twin is
 * installed by channels.js as window.createChannelInvite). The menu item threw
 * and the settings change silently did nothing, so a server invite was never
 * created or regenerated with the chosen expiry / max uses.
 *
 * Scalar assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;

const { createServerInvite } = await import(
  '../../src/js/modules/servers/parts/server-membership.js'
);

test('createServerInvite is installed as a window global', () => {
  assert.equal(
    typeof window.createServerInvite,
    'function',
    'the server menu and the invite settings handlers call window.createServerInvite',
  );
  assert.equal(
    window.createServerInvite,
    createServerInvite,
    'the global resolves to the guarded implementation, not a stale copy',
  );
});
