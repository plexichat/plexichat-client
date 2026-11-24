// Regression: the @mention suggestion dropdown exposed role=listbox /
// role=option / aria-selected, but the composer input that owns focus was never
// wired as a combobox: no role=combobox, aria-expanded, aria-controls or
// aria-activedescendant. Screen-reader users therefore got no announcement that
// a suggestion list had opened and no way to know which row was highlighted.
// This pins the full combobox/listbox contract on the common @mention path.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const mentionsSrc = fs
    .readFileSync(new URL('../../src/js/mentions.js', import.meta.url), 'utf8')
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

    const makeInput = () => {
        const input = document.createElement('input');
        document.body.appendChild(input);
        input.value = 'hey @ali';
        input.setSelectionRange(input.value.length, input.value.length);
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

const members = [
    { id: '42', username: 'alice' },
    { id: '43', username: 'alicia' },
];

test('the composer input is a combobox controlling the mention listbox', () => {
    const { document, makeInput, handleMentionInput } = loadMentions(members);
    const input = makeInput();

    handleMentionInput(input);

    const dropdown = document.getElementById('mention-autocomplete');
    assert.ok(dropdown, 'the suggestion list is mounted');
    assert.equal(dropdown.getAttribute('role'), 'listbox', 'the popup is a listbox');

    assert.equal(input.getAttribute('role'), 'combobox', 'the focused input is a combobox');
    assert.equal(input.getAttribute('aria-autocomplete'), 'list', 'it announces list autocomplete');
    assert.equal(input.getAttribute('aria-expanded'), 'true', 'the popup is announced open');
    assert.equal(input.getAttribute('aria-controls'), dropdown.id, 'aria-controls points at the listbox');
});

test('the highlighted option has a stable id tracked by aria-activedescendant', () => {
    const { document, makeInput, handleMentionInput, MentionAutocomplete } = loadMentions(members);
    const input = makeInput();

    handleMentionInput(input);

    const options = [...document.querySelectorAll('#mention-autocomplete .mention-item')];
    assert.equal(options.length, 2, 'two selectable rows');
    for (const option of options) {
        assert.ok(option.id, 'every option has an id');
        assert.equal(option.getAttribute('role'), 'option', 'the row is an option');
        assert.ok(['true', 'false'].includes(option.getAttribute('aria-selected')),
            'each row reports an explicit aria-selected state');
    }
    assert.equal(options[0].getAttribute('aria-selected'), 'true', 'the highlighted row reports true');

    assert.equal(input.getAttribute('aria-activedescendant'), options[0].id,
        'aria-activedescendant starts on the highlighted row');

    MentionAutocomplete.selectNext();
    assert.equal(input.getAttribute('aria-activedescendant'), options[1].id,
        'aria-activedescendant follows the arrow-key highlight');
    assert.equal(options[0].getAttribute('aria-selected'), 'false');
    assert.equal(options[1].getAttribute('aria-selected'), 'true');
});

test('hiding the dropdown closes the combobox and clears the active option', () => {
    const { document, makeInput, handleMentionInput, MentionAutocomplete } = loadMentions(members);
    const input = makeInput();

    handleMentionInput(input);
    assert.equal(input.getAttribute('aria-expanded'), 'true');

    MentionAutocomplete.hide();

    assert.equal(input.getAttribute('aria-expanded'), 'false', 'aria-expanded reflects the closed popup');
    assert.equal(input.hasAttribute('aria-activedescendant'), false,
        'no stale active option is announced when the popup is closed');
    assert.ok(document.getElementById('mention-autocomplete').classList.contains('hidden'));
});
