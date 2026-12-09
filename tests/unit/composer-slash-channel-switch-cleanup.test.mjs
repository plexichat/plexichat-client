/**
 * Regression: the slash-command popup survived a channel switch.
 *
 * selectChannel() swaps the shared textarea to the incoming channel's draft
 * and dismisses the @mention popup (mention-channel-switch-stale-suggestions),
 * but it never dismissed the slash popup: SlashCommands was a closure-local
 * in setupComposerListeners(), unreachable from the switch seam. The only
 * dismissal was the 150ms blur timer, and the rail path's
 * focusAfterChannelSwitch() refocus cancels that timer -- so the outgoing
 * channel's list, results and aria-expanded=true stayed painted over the new
 * channel's draft, where Enter/Tab could confirm a stale suggestion.
 *
 * The fix exposes SlashCommands on window (mirroring MentionAutocomplete),
 * hides it on a real channel change, and makes hide() cancel the pending
 * blur dismissal (one handle, cleared before every re-arm) so a timer armed
 * in the outgoing channel cannot close a popup reopened in the incoming one.
 * Scalar/boolean assertions only, driven through the real composer listeners
 * in happy-dom with controllable timers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const {
  SLASH_COMMANDS,
  SLASH_MODES,
  filterSlashCommands,
  getSlashPopupState,
} = await import('../../src/js/app/slash-commands.js');

const {
  SLOWMODE_CUSTOM,
  SLOWMODE_DEFAULT,
  SLOWMODE_PRESETS,
  slowmodeRawValue,
  validateSlowmode,
} = await import('../../src/js/app/slowmode-validate.js');

const composerSrc = fs
  .readFileSync(new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];?[ \t]*$/gm, '')
  .replace('export function setupComposerListeners()', 'function setupComposerListeners()');

function loadComposer() {
  const window = new Window({ url: 'https://plexichat.example' });
  const { document } = window;
  const AppState = {
    currentServer: null,
    currentChannel: { channel_type: 'text' },
    currentUser: { id: 'me' },
    members: {},
    relationships: [],
    conversations: [],
    roles: {},
    pendingAttachments: [],
    replyingTo: null,
    editingMessage: null,
  };
  // Controllable timers: the 150ms blur dismissal must be cancellable and
  // must never be orphaned by a second blur overwriting its handle.
  const timers = new Map();
  let seq = 0;
  const fakeSetTimeout = (fn, ms) => { const id = ++seq; timers.set(id, { fn, ms }); return id; };
  const fakeClearTimeout = (id) => { timers.delete(id); };
  const pendingBlurTimers = () => [...timers.values()].filter((t) => t.ms === 150).length;
  const flushTimers = () => {
    for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); }
  };

  const quietConsole = { log() {}, warn() {}, error() {} };
  const noop = () => {};
  const run = new Function(
    'window', 'document', 'AppState', 'PlexiAPI', 'console',
    'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
    'sendTypingIndicator', 'stopTypingIndicator',
    'openPollComposerGlobal', 'clearAttachmentPreviews',
    'renderAttachmentPreviews', 'queueAttachmentError', 'wireInviteCopy',
    'flagFieldError', 'clearFieldError',
    'SLASH_COMMANDS', 'SLASH_MODES', 'filterSlashCommands', 'getSlashPopupState',
    'MentionAutocomplete',
    'initCreateChannelAnnouncer', 'announceCreateChannelError',
    'clearCreateChannelAnnouncement', 'createCreationDraftGuard',
    'SLOWMODE_CUSTOM', 'SLOWMODE_DEFAULT', 'SLOWMODE_PRESETS',
    'slowmodeRawValue', 'validateSlowmode', 'describeInviteError', 'takeJoinError',
    composerSrc + '\nreturn { setupComposerListeners };',
  );
  const api = run(
    window, document, AppState,
    { uploadAttachment: async () => null },
    quietConsole,
    (fn) => { fn(); return 1; }, noop,
    fakeSetTimeout, fakeClearTimeout,
    noop, noop,
    noop, noop, noop, noop, noop,
    noop, noop,
    SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
    { isVisible: false, hide() {}, hasSelection() { return false; }, selectNext() {}, selectPrev() {}, confirmSelection() {} },
    noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
    SLOWMODE_CUSTOM, SLOWMODE_DEFAULT, SLOWMODE_PRESETS,
    slowmodeRawValue, validateSlowmode, noop, () => null,
  );

  document.body.innerHTML =
    '<div id="composer-wrap"><textarea id="message-input"></textarea>' +
    '<form id="message-form"><button type="submit"></button></form></div>';
  window.escapeHtml = (s) => String(s ?? '');
  window.handleMentionInput = noop;

  api.setupComposerListeners();
  const input = document.getElementById('message-input');

  const type = (value) => {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const menu = () => document.getElementById('slash-command-menu');

  return { window, document, input, type, menu, timers, pendingBlurTimers, flushTimers };
}

test('the slash popup is reachable from the channel-switch seam and hide() dismisses it', () => {
  const { window, input, type, menu } = loadComposer();

  type('/');
  assert.equal(menu().classList.contains('hidden'), false, 'popup opens for a slash query');
  assert.equal(input.getAttribute('aria-expanded'), 'true');

  assert.equal(typeof window.SlashCommands?.hide, 'function',
    'setupComposerListeners exposes SlashCommands so selectChannel can dismiss it');
  window.SlashCommands.hide();

  assert.equal(menu().classList.contains('hidden'), true, 'hide() closes the popup');
  assert.equal(window.SlashCommands.isVisible, false);
  assert.equal(window.SlashCommands.results.length, 0, 'no stale results are retained');
  assert.equal(input.getAttribute('aria-expanded'), 'false',
    'the combobox no longer announces an open list in the new channel');
});

test('hide() cancels the pending blur dismissal so it cannot close a reopened popup', () => {
  const { window, input, type, menu, pendingBlurTimers, flushTimers } = loadComposer();

  type('/');
  input.dispatchEvent(new window.Event('blur'));
  assert.equal(pendingBlurTimers(), 1, 'blur arms one deferred dismissal');

  // Channel switch: selectChannel calls hide() directly.
  window.SlashCommands.hide();
  assert.equal(pendingBlurTimers(), 0, 'hide() cancels the pending blur timer');

  // The user opens a fresh slash popup in the incoming channel; the outgoing
  // channel's timer (had it survived) would have fired here and closed it.
  type('/');
  assert.equal(menu().classList.contains('hidden'), false, 'popup reopened in the new channel');
  flushTimers();
  assert.equal(menu().classList.contains('hidden'), false,
    'no stale blur timer fires over the new channel');
});

test('a second blur does not orphan the first blur timer', () => {
  const { window, input, type, pendingBlurTimers } = loadComposer();

  type('/');
  input.dispatchEvent(new window.Event('blur'));
  input.dispatchEvent(new window.Event('blur'));

  assert.equal(pendingBlurTimers(), 1,
    're-arming clears the previous handle instead of overwriting it');
  assert.equal(typeof window.SlashCommands?.hide, 'function');
});

test('selectChannel dismisses the slash popup on a real channel change, after the draft swap', () => {
  const channelsSrc = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-channels-menus.js', import.meta.url),
    'utf8',
  );

  const slashHideAt = channelsSrc.indexOf('window.SlashCommands?.hide()');
  assert.notEqual(slashHideAt, -1, 'selectChannel must hide the slash popup');

  const draftAt = channelsSrc.indexOf('composerEl.value = incomingDraft;');
  assert.notEqual(draftAt, -1, 'selectChannel restores the incoming draft');
  assert.equal(slashHideAt > draftAt, true,
    'the popup is dismissed only after the textarea was swapped to the new draft');

  const mentionHideAt = channelsSrc.indexOf('window.MentionAutocomplete?.hide()');
  assert.notEqual(mentionHideAt, -1);
  assert.equal(slashHideAt > mentionHideAt, true,
    'the slash dismissal sits beside the existing mention dismissal');

  assert.match(channelsSrc,
    /String\(oldChannelId \?\? ''\) !== String\(channelId\)/,
    'dismissal is guarded to a real channel change');
  assert.equal(
    channelsSrc.split('window.SlashCommands?.hide()').length - 1,
    1,
    'exactly one slash-dismissal seam in selectChannel',
  );
});
