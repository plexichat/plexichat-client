// Usability regression: the PlexiScript run-panel terminal cleared its output
// container on every rerender, then appended nothing when the filtered slice
// was empty. A filter that matched no lines (or a fresh session with no output
// at all) left a blank terminal indistinguishable from a broken panel.
//
// Assertions stay scalar/boolean (text, element counts, attributes) on purpose:
// this suite must never deep-diff happy-dom DOM graphs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;

const { createRunPanel } = await import('../../src/js/plexiscript/runpanel.js');

const EMPTY_CLASS = 'plexiscript-terminal-empty';

function setup(entries = [], filter = { level: 'all', query: '' }) {
    document.body.innerHTML = '<div id="ps-terminal-out"></div>';
    const state = { terminalEntries: entries, terminalFilter: filter };
    const panel = createRunPanel({
        MODAL_ID: 'ps',
        state,
        $: (id) => document.getElementById(id),
    });
    panel.rerenderTerminal();
    return { panel, state, out: document.getElementById('ps-terminal-out') };
}

function emptyState(out) {
    return out.querySelectorAll(`.empty-state.${EMPTY_CLASS}`);
}

test('an untouched terminal shows an explanatory empty state, not a blank panel', () => {
    const { out } = setup([], { level: 'all', query: '' });
    assert.equal(emptyState(out).length, 1, 'exactly one scoped empty state');
    assert.equal(emptyState(out)[0].getAttribute('role'), 'status');
    assert.equal(
        String(out.textContent).includes('No output'),
        true,
        `fresh terminal must explain itself, got: ${JSON.stringify(String(out.textContent))}`,
    );
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 0, 'no phantom output rows');
});

test('a filter matching no lines explains that the filter, not the program, hid the output', () => {
    const entries = [
        { text: 'hello', kind: 'log' },
        { text: 'boom', kind: 'error' },
    ];
    const { out } = setup(entries, { level: 'error', query: 'not-present' });
    assert.equal(emptyState(out).length, 1, 'empty state is scoped to the filtered result');
    const text = String(out.textContent);
    assert.equal(text.includes('filter'), true, `filtered-empty copy must mention the filter, got: ${JSON.stringify(text)}`);
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 0, 'no stale rows survive a filter miss');
});

test('matching output renders normally with no empty state', () => {
    const entries = [
        { text: 'hello', kind: 'log' },
        { text: 'boom', kind: 'error' },
    ];
    const { out } = setup(entries, { level: 'error', query: '' });
    assert.equal(emptyState(out).length, 0, 'no empty state when rows match');
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 1, 'only the matching row renders');
    assert.equal(String(out.textContent).includes('boom'), true);
    assert.equal(String(out.textContent).includes('hello'), false);
});

test('the empty state follows the current render data across filter and entry changes', () => {
    const { panel, state, out } = setup([], { level: 'all', query: '' });
    assert.equal(emptyState(out).length, 1, 'no entries -> empty state');

    state.terminalEntries = [{ text: 'kept', kind: 'log' }];
    panel.rerenderTerminal();
    assert.equal(emptyState(out).length, 0, 'entries -> no empty state');
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 1);

    state.terminalFilter = { level: 'all', query: 'missing' };
    panel.rerenderTerminal();
    assert.equal(emptyState(out).length, 1, 'filter miss -> empty state returns');
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 0, 'no stale row survives');

    state.terminalFilter = { level: 'all', query: '' };
    panel.rerenderTerminal();
    assert.equal(emptyState(out).length, 0, 'filter cleared -> empty state gone');
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 1, 'row restored');

    state.terminalEntries = [];
    panel.rerenderTerminal();
    assert.equal(emptyState(out).length, 1, 'entries cleared -> fresh-session copy again');
    assert.equal(String(out.textContent).includes('No output'), true);
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 0, 'no row leaks across renders');
});
