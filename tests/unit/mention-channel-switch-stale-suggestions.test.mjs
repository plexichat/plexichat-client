// Regression: stale @mention suggestions survived a channel switch.
//
// selectChannel() swaps the shared textarea to the incoming channel's draft
// (programmatically, so no `input` event fires), but never dismissed the
// mention popup. The dropdown kept showing the outgoing channel's roster
// with a mentionStart pointing into text that no longer exists in the new
// channel, so Enter/Tab could insert an old-channel user at the wrong
// offset. And hide() -- used by Escape, blur and slash switches -- did not
// cancel the 60ms search debounce, so a search scheduled just before
// dismissal fired afterwards and resurrected the popup.
//
// The fix: selectChannel hides the mention popup on a real channel change,
// and hide() cancels the pending debounce. Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const ROOT = new URL('../../', import.meta.url);
const mentionsSrc = fs
    .readFileSync(new URL('src/js/mentions.js', ROOT), 'utf8')
    .replace(/^import .*$(\n|$)/gm, '');
const channelsSrc = fs.readFileSync(
    new URL('src/js/modules/servers/parts/server-channels-menus.js', ROOT),
    'utf8',
);

function loadMentions() {
    const window = new Window({ url: 'https://plexichat.example' });
    const { document } = window;
    const AppState = {
        currentServer: null,
        currentChannel: { id: 'chan-a', channel_type: 'text' },
        currentUser: { id: 'me' },
        members: {},
        relationships: [],
        conversations: [],
        roles: {},
    };
    // Controllable timers: the debounce must be cancellable by hide().
    const timers = new Map();
    let seq = 0;
    const fakeSetTimeout = (fn) => { const id = ++seq; timers.set(id, fn); return id; };
    const fakeClearTimeout = (id) => { timers.delete(id); };
    const flushTimers = () => {
        for (const [id, fn] of [...timers]) { timers.delete(id); fn(); }
    };

    const run = new Function(
        'window', 'document', 'AppState', 'getAuthenticatedMediaUrl',
        'getMentionableUsersView', 'invalidateMentionableUsers',
        'escapeHtml', 'escapeAttribute', 'sanitizeUrl', 'console',
        'getAvatarColor', 'setTimeout', 'clearTimeout',
        mentionsSrc,
    );
    const identity = (v) => String(v ?? '');
    run(
        window, document, AppState,
        (url) => url || '',
        () => [{ id: '42', username: 'alice' }, { id: '43', username: 'alicia' }],
        () => {},
        identity, identity, identity,
        { log() {}, warn() {}, error() {} },
        () => 'hsl(0 0% 50%)',
        fakeSetTimeout, fakeClearTimeout,
    );

    const input = document.createElement('textarea');
    document.body.appendChild(input);
    input.getBoundingClientRect = () => ({
        left: 10, top: 10, right: 100, bottom: 30,
        width: 90, height: 20, x: 10, y: 10,
    });
    const type = (value) => {
        input.value = value;
        input.setSelectionRange(value.length, value.length);
        window.handleMentionInput(input);
    };
    const dropdown = () => document.getElementById('mention-autocomplete');
    const isOpen = () => !!dropdown() && !dropdown().classList.contains('hidden');

    return {
        window, document, input, type, flushTimers, timers, dropdown, isOpen,
        MentionAutocomplete: window.MentionAutocomplete,
    };
}

test('control: a flushed @query opens the mention popup', () => {
    const { type, flushTimers, isOpen, input } = loadMentions();

    type('hey @ali');
    flushTimers();

    assert.equal(isOpen(), true, 'popup opens for the query');
    assert.equal(input.getAttribute('aria-expanded'), 'true');
});

test('hide() cancels a pending debounced search so it cannot resurrect the popup', () => {
    const { type, flushTimers, timers, isOpen, input, MentionAutocomplete } = loadMentions();

    type('hey @ali');
    flushTimers();
    assert.equal(isOpen(), true, 'popup is open before dismissal');

    // A further keystroke schedules a new search; dismissing (Escape, blur,
    // or the channel-switch hide) before it fires must cancel it.
    type('hey @alic');
    assert.equal(timers.size, 1, 'one search is pending');
    MentionAutocomplete.hide();
    assert.equal(timers.size, 0, 'hide() cancels the pending debounce');
    flushTimers();

    assert.equal(isOpen(), false, 'the popup does not reopen after dismissal');
    assert.equal(MentionAutocomplete.isVisible, false);
    assert.equal(MentionAutocomplete.matches.length, 0, 'no stale matches are retained');
    assert.equal(MentionAutocomplete.mentionStart, -1, 'no stale mention start is retained');
    assert.equal(input.getAttribute('aria-expanded'), 'false',
        'the combobox no longer announces an open list');
});

test('selectChannel dismisses the mention popup when the channel changes', () => {
    const hideAt = channelsSrc.indexOf('window.MentionAutocomplete?.hide()');
    assert.notEqual(hideAt, -1,
        'selectChannel must hide the mention popup (was: never referenced)');

    const draftAt = channelsSrc.indexOf('composerEl.value = incomingDraft;');
    assert.notEqual(draftAt, -1, 'selectChannel restores the incoming draft');
    assert.equal(hideAt > draftAt, true,
        'the popup is dismissed only after the textarea was swapped to the new draft');

    assert.match(channelsSrc,
        /String\(oldChannelId \?\? ''\) !== String\(channelId\)/,
        'dismissal is guarded to a real channel change');
    assert.equal(
        channelsSrc.split('window.MentionAutocomplete?.hide()').length - 1,
        1,
        'exactly one mention-dismissal seam in selectChannel',
    );
});
