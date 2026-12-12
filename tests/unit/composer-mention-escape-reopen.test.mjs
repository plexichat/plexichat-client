// Regression: handleMentionInput() deduplicates keystrokes with the module-level
// `_lastMentionQuery` cache. Dismissing the dropdown (Escape, blur, or switching
// to a slash query) calls MentionAutocomplete.hide() but never cleared that
// cache, so retyping the *same* @query was treated as a no-op: no dropdown, no
// combobox announcement, and no way to recover without editing the text first.
// The cache is now reset on hide(), so a dismissed suggestion can be reopened
// by retyping the identical query.
//
// Scalar/attribute assertions only — no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const ROOT = new URL('../../', import.meta.url);
const mentionsSrc = fs
    .readFileSync(new URL('src/js/mentions.js', ROOT), 'utf8')
    .replace(/^import .*$(\n|$)/gm, '');
// listeners-composer.js imports the slowmode constants from
// ./slowmode-validate.js; this harness strips import lines before evaluating
// the module body, so the eval'd function resolves them as free identifiers.
// Bind the real module values (not copies) where that resolution looks.
const slowmode = await import('../../src/js/app/slowmode-validate.js');
Object.assign(globalThis, {
  SLOWMODE_CUSTOM: slowmode.SLOWMODE_CUSTOM,
  SLOWMODE_DEFAULT: slowmode.SLOWMODE_DEFAULT,
  SLOWMODE_PRESETS: slowmode.SLOWMODE_PRESETS,
});

const composerSrc = fs
    .readFileSync(new URL('src/js/app/listeners-composer.js', ROOT), 'utf8')
    .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];?[ \t]*$/gm, '')
    .replace('export function setupComposerListeners()', 'function setupComposerListeners()');

const {
    SLASH_COMMANDS,
    SLASH_MODES,
    filterSlashCommands,
    getSlashPopupState,
} = await import('../../src/js/app/slash-commands.js');

function loadComposer() {
    const window = new Window({ url: 'https://plexichat.example' });
    const { document } = window;
    const members = [{ id: '42', username: 'alice' }];
    const AppState = {
        currentServer: null,
        currentChannel: null,
        currentUser: { id: 'me' },
        members: {},
        relationships: [],
        conversations: [],
        roles: {},
        pendingAttachments: [],
        replyingTo: null,
        editingMessage: null,
    };
    const noop = () => {};
    const syncTimeout = (fn) => { fn(); return 1; };
    const identity = (v) => String(v ?? '');
    const quietConsole = { log() {}, warn() {}, error() {} };

    const runMentions = new Function(
        'window', 'document', 'AppState', 'getAuthenticatedMediaUrl',
        'getMentionableUsersView', 'invalidateMentionableUsers',
        'escapeHtml', 'escapeAttribute', 'sanitizeUrl', 'console',
        'getAvatarColor', 'setTimeout', 'clearTimeout', mentionsSrc,
    );
    runMentions(
        window, document, AppState, (url) => url || '',
        () => members, noop, identity, identity, identity, quietConsole,
        () => 'hsl(0 0% 50%)', syncTimeout, noop,
    );

    const runComposer = new Function(
        'window', 'document', 'AppState', 'PlexiAPI', 'console',
        'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
        'sendTypingIndicator', 'stopTypingIndicator', 'openPollComposerGlobal',
        'clearAttachmentPreviews', 'renderAttachmentPreviews', 'queueAttachmentError',
        'wireInviteCopy', 'flagFieldError', 'clearFieldError',
        'SLASH_COMMANDS', 'SLASH_MODES', 'filterSlashCommands', 'getSlashPopupState',
        'MentionAutocomplete',
        'initCreateChannelAnnouncer', 'announceCreateChannelError',
        'clearCreateChannelAnnouncement', 'createCreationDraftGuard',
        composerSrc + '\nreturn { setupComposerListeners };',
    );
    const api = runComposer(
        window, document, AppState, { uploadAttachment: async () => null }, quietConsole,
        (fn) => { fn(); return 1; }, noop, syncTimeout, noop,
        noop, noop, noop, noop, noop, noop, noop, noop, noop,
        SLASH_COMMANDS, SLASH_MODES, filterSlashCommands, getSlashPopupState,
        window.MentionAutocomplete,
        noop, noop, noop, () => ({ markDirty: noop, mayClose: () => true }),
    );

    document.body.innerHTML =
        '<div id="composer-wrap"><textarea id="message-input"></textarea>' +
        '<form id="message-form"><button type="submit"></button></form></div>';
    window.escapeHtml = identity;

    api.setupComposerListeners();
    const input = document.getElementById('message-input');
    input.getBoundingClientRect = () => ({
        left: 10, top: 10, right: 100, bottom: 30,
        width: 90, height: 20, x: 10, y: 10,
    });

    const type = (value) => {
        input.value = value;
        input.setSelectionRange(value.length, value.length);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const press = (key) => input.dispatchEvent(
        new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
    const dropdown = () => document.getElementById('mention-autocomplete');
    const isOpen = () => !!dropdown() && !dropdown().classList.contains('hidden');

    return { document, input, type, press, dropdown, isOpen };
}

test('retyping the same @query after Escape reopens the suggestion list', () => {
    const { input, type, press, isOpen } = loadComposer();

    type('hey @ali');
    assert.equal(isOpen(), true, 'the mention list opens for the first query');
    assert.equal(input.getAttribute('aria-expanded'), 'true');

    press('Escape');
    assert.equal(isOpen(), false, 'Escape dismisses the list');
    assert.equal(input.getAttribute('aria-expanded'), 'false');

    type('hey @ali');
    assert.equal(isOpen(), true,
        'an identical query must reopen the dismissed suggestion list');
    assert.equal(input.getAttribute('aria-expanded'), 'true',
        'the combobox announces the reopened list');
});

test('a slash query does not poison the mention query cache', () => {
    const { input, type, isOpen } = loadComposer();

    type('hey @ali');
    assert.equal(isOpen(), true, 'mention list opens first');

    // Switching to a slash query hides the mention popup through the
    // composer's mutual-exclusion path; coming back to the same text must not
    // be mistaken for an unchanged query.
    type('/sp');
    assert.equal(isOpen(), false, 'the mention list is hidden while a slash query is active');

    type('hey @ali');
    assert.equal(isOpen(), true, 'returning to the same @query reopens the list');
    assert.ok(input.getAttribute('aria-activedescendant'),
        'the reopened list announces an active option again');
});
