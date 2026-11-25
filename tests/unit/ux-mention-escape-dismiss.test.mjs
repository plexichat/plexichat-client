// Regression: an unmatched @mention query keeps the dropdown mounted as the
// "No users found" status while isVisible=false, so the composer's active-list
// Escape branch never runs and the popup survived Escape. The combobox also
// reported aria-expanded="true" even though no option was selectable.
// Assertions are scalar/attribute checks only - no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const ROOT = new URL('../../', import.meta.url);
const mentionsSrc = fs
    .readFileSync(new URL('src/js/mentions.js', ROOT), 'utf8')
    .replace(/^import .*$(\n|$)/gm, '');
const composerSrc = fs.readFileSync(
    new URL('src/js/app/listeners-composer.js', ROOT),
    'utf8',
);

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
        () => members,
        () => {},
        identity,
        identity,
        identity,
        quietConsole,
        () => 'hsl(0 0% 50%)',
        (fn) => { fn(); return 1; },
        () => {},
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

const members = [{ id: '42', username: 'alice' }];

test('aria-expanded follows whether any suggestion is selectable', () => {
    const empty = loadMentions([]);
    const emptyInput = empty.makeInput('hey @zzz');
    empty.handleMentionInput(emptyInput);
    const dropdown = empty.document.getElementById('mention-autocomplete');
    assert.ok(dropdown, 'the informational popup is still mounted');
    assert.equal(dropdown.querySelectorAll('.mention-item').length, 0);
    assert.equal(empty.MentionAutocomplete.isVisible, false, 'no active option');
    assert.equal(emptyInput.getAttribute('role'), 'combobox');
    assert.equal(emptyInput.getAttribute('aria-controls'), dropdown.id);
    assert.equal(emptyInput.getAttribute('aria-expanded'), 'false',
        'aria-expanded agrees with the inactive suggestion list');
    assert.equal(emptyInput.hasAttribute('aria-activedescendant'), false);

    const full = loadMentions(members);
    const fullInput = full.makeInput('hey @ali');
    full.handleMentionInput(fullInput);
    assert.equal(full.MentionAutocomplete.isVisible, true);
    assert.equal(fullInput.getAttribute('aria-expanded'), 'true',
        'aria-expanded is true when a row can be confirmed');
    assert.equal(fullInput.getAttribute('aria-activedescendant'), 'mention-option-0');
});

test('hiding the empty-state popup clears its combobox state', () => {
    const { document, makeInput, MentionAutocomplete, handleMentionInput } = loadMentions([]);
    const input = makeInput('hey @zzz');
    handleMentionInput(input);
    assert.equal(document.getElementById('mention-autocomplete').classList.contains('hidden'), false);

    MentionAutocomplete.hide();

    assert.equal(document.getElementById('mention-autocomplete').classList.contains('hidden'), true,
        'the informational dropdown is dismissed');
    assert.equal(input.getAttribute('aria-expanded'), 'false');
    assert.equal(input.hasAttribute('aria-activedescendant'), false,
        'no stale active option is announced');
});

test('the generic composer Escape path dismisses the empty-state mention popup', () => {
    // The active-list Escape branch returns early for an unmatched query, so
    // the later generic Escape branch is the only place that can close the
    // visible "No users found" dropdown. Pin it there with a scalar source
    // check (no DOM construction needed for the composer module).
    const start = composerSrc.indexOf('if (SlashCommands.isVisible) {');
    const end = composerSrc.indexOf('// Dismiss both suggestion lists');
    assert.ok(start > -1 && end > start, 'composer keydown block located');
    const keydown = composerSrc.slice(start, end);
    const esc = keydown.indexOf('if (e.key === "Escape") {', keydown.indexOf('// Enter sends'));
    assert.ok(esc > -1, 'generic Escape branch located');
    const generic = keydown.slice(esc);
    assert.match(generic, /SlashCommands\.hide\(\)/, 'slash popup is closed on Escape');
    assert.match(generic, /MentionAutocomplete\.hide\(\)/,
        'mention popup is closed on Escape even without matches');
});
