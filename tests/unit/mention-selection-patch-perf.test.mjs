// Regression: hovering an autocomplete row or pressing an arrow key only moves
// the highlight, but MentionAutocomplete used to call render() for both. That
// rebuilt every row's HTML, re-ran the escape/URL guards and re-bound a click +
// mouseenter listener pair per row on every hover / key-repeat. The selection
// is now patched onto the existing nodes in place. This pins DOM identity,
// correct class/aria state, intact XSS guards and the avoided work.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';

await import('../../src/js/mentions.js');
const MentionAutocomplete = window.MentionAutocomplete;

const EVIL_AVATAR = 'https://evil.example/a" onmouseover="globalThis.__mentionPwned=1';
const EVIL_NAME = '<img src=x onerror="globalThis.__mentionPwned=1">';

function setup() {
    let el = document.getElementById('mention-autocomplete');
    if (!el) {
        el = document.createElement('div');
        el.id = 'mention-autocomplete';
        document.body.appendChild(el);
    }
    el.innerHTML = '';
    MentionAutocomplete.matches = Array.from({ length: 8 }, (_, i) => ({
        id: `u${i}`,
        username: i === 3 ? EVIL_NAME : `user${i}`,
        avatar_url: i === 5 ? EVIL_AVATAR : '',
    }));
    MentionAutocomplete.selectedIndex = 0;
    MentionAutocomplete.render();
    return el;
}

function selectedIndexes(el) {
    return [...el.querySelectorAll('.mention-item')]
        .map((row, i) => (row.classList.contains('selected') ? i : -1))
        .filter((i) => i >= 0);
}

function ariaStates(el) {
    return [...el.querySelectorAll('.mention-item')].map((row) => row.getAttribute('aria-selected'));
}

test('arrow-key selection patches the existing rows instead of rebuilding them', () => {
    const el = setup();
    const rowsBefore = [...el.querySelectorAll('.mention-item')];
    const markupBefore = el.innerHTML;
    const realRender = MentionAutocomplete.render;
    let renderCalls = 0;
    MentionAutocomplete.render = function (...args) {
        renderCalls += 1;
        return realRender.apply(this, args);
    };
    try {
        MentionAutocomplete.selectNext();
        assert.equal(renderCalls, 0, 'selectNext must not rebuild the dropdown');
        assert.equal(MentionAutocomplete.selectedIndex, 1);
        assert.deepEqual(selectedIndexes(el), [1]);
        assert.deepEqual(ariaStates(el), ['false', 'true', 'false', 'false', 'false', 'false', 'false', 'false']);

        MentionAutocomplete.selectPrev();
        assert.equal(renderCalls, 0, 'selectPrev must not rebuild the dropdown');
        assert.equal(MentionAutocomplete.selectedIndex, 0);
        assert.deepEqual(selectedIndexes(el), [0]);

        // Wrap-around still patches in place.
        MentionAutocomplete.selectedIndex = 7;
        MentionAutocomplete.selectNext();
        assert.equal(MentionAutocomplete.selectedIndex, 0);
        assert.equal(renderCalls, 0);
        assert.deepEqual(selectedIndexes(el), [0]);
    } finally {
        MentionAutocomplete.render = realRender;
    }

    assert.ok([...el.querySelectorAll('.mention-item')].length === rowsBefore.length && [...el.querySelectorAll('.mention-item')].every((node, i) => node === rowsBefore[i]), 'row DOM nodes keep their identity');
    // classList.toggle normalizes the trailing space in class="mention-item ";
    // compare with that cosmetic difference normalized. Every escaped payload
    // and avatar style must remain byte-identical.
    const normalize = (html) => html.replace(/class="mention-item\s*"/g, 'class="mention-item"');
    assert.equal(normalize(el.innerHTML), normalize(markupBefore),
        'no markup was regenerated (only class/aria were patched)');
});

test('arrow-key selection scrolls the active mention row into view (block: nearest)', () => {
    const input = document.createElement('textarea');
    input.id = 'composer-input';
    document.body.appendChild(input);
    MentionAutocomplete.input = input;

    const el = setup();
    const calls = [];
    const proto = window.Element.prototype;
    const original = proto.scrollIntoView;
    proto.scrollIntoView = function (arg) { calls.push({ node: this, arg }); };
    try {
        input.focus();

        MentionAutocomplete.selectedIndex = 0;
        MentionAutocomplete.updateSelection();
        assert.equal(calls.length, 1, 'one scroll-into-view call on selection change');
        assert.deepEqual(calls[0].arg, { block: 'nearest' });
        assert.equal(calls[0].node.id, 'mention-option-0');
        assert.equal(input.getAttribute('aria-activedescendant'), 'mention-option-0',
            'active descendant stays synced');
        assert.ok(document.activeElement === input, 'focus stays in the composer input');

        calls.length = 0;
        MentionAutocomplete.selectNext();
        assert.equal(calls.length, 1);
        assert.deepEqual(calls[0].arg, { block: 'nearest' });
        assert.equal(calls[0].node.id, 'mention-option-1');
        assert.equal(input.getAttribute('aria-activedescendant'), 'mention-option-1');
        assert.ok(document.activeElement === input);

        MentionAutocomplete.selectedIndex = -1;
        MentionAutocomplete.updateSelection();
        assert.equal(calls.length, 1, 'no scroll call when no option is selected');
        assert.equal(input.hasAttribute('aria-activedescendant'), false);
    } finally {
        proto.scrollIntoView = original;
        input.remove();
        MentionAutocomplete.input = null;
    }
});

test('mouseenter moves the highlight without rebuilding or re-binding rows', () => {
    const el = setup();
    const rows = [...el.querySelectorAll('.mention-item')];
    const realRender = MentionAutocomplete.render;
    let renderCalls = 0;
    MentionAutocomplete.render = function (...args) {
        renderCalls += 1;
        return realRender.apply(this, args);
    };
    try {
        rows[4].dispatchEvent(new window.Event('mouseenter', { bubbles: false }));
        assert.equal(MentionAutocomplete.selectedIndex, 4);
        assert.equal(renderCalls, 0, 'hover must not rebuild the dropdown');
        assert.deepEqual(selectedIndexes(el), [4]);
        assert.ok([...el.querySelectorAll('.mention-item')].length === rows.length && [...el.querySelectorAll('.mention-item')].every((node, i) => node === rows[i]), 'every row node is preserved across hover');
    } finally {
        MentionAutocomplete.render = realRender;
    }
});

test('XSS guards stay intact after in-place selection patches', () => {
    const el = setup();
    MentionAutocomplete.selectNext();
    const rows = [...el.querySelectorAll('.mention-item')];
    rows[4].dispatchEvent(new window.Event('mouseenter', { bubbles: false }));
    assert.equal(globalThis.__mentionPwned, undefined);
    assert.equal(el.querySelector('[onmouseover]'), null);
    assert.equal(el.querySelector('[onerror]'), null);
    assert.equal(el.querySelectorAll('img').length, 0, 'username payload is still encoded');
    assert.match(el.innerHTML, /&lt;img/, 'escaped markup survives the selection patch');
    const avatar = el.querySelectorAll('.mention-avatar')[5];
    assert.equal(avatar.getAttribute('onmouseover'), null);
    assert.ok(avatar.getAttribute('style'), 'the intended background style remains');
});

test('before/after: patching selection is far cheaper than a full row rebuild', (t) => {
    const el = setup();
    const N = 200;

    // "Before": the old hover/key handler called render() each time.
    let h = process.hrtime.bigint();
    for (let i = 0; i < N; i += 1) MentionAutocomplete.render();
    const rebuildMs = Number(process.hrtime.bigint() - h) / 1e6;

    // "After": patch the two selection attributes on the existing rows.
    h = process.hrtime.bigint();
    for (let i = 0; i < N; i += 1) MentionAutocomplete.updateSelection();
    const patchMs = Number(process.hrtime.bigint() - h) / 1e6;

    t.diagnostic(`full rebuild ${rebuildMs.toFixed(1)}ms vs in-place patch ${patchMs.toFixed(1)}ms over ${N} selections`);
    assert.ok(patchMs < rebuildMs,
        `patch (${patchMs.toFixed(1)}ms) should beat full rebuild (${rebuildMs.toFixed(1)}ms)`);
    assert.ok(el.querySelectorAll('.mention-item').length === 8, 'list size unchanged');
});
