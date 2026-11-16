/**
 * PlexiBoard home search: shared free-text matching plus the local ownership
 * filters (all / mine / shared / pinned) and the search toolbar DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    BOARD_OWNERSHIP_FILTERS,
    filterBoards,
    normalizeOwnership,
    renderBoardSearch,
    renderBoardSearchStatus,
} = await import('../../src/js/suite/apps/plexiboard/search.js');

const BOARDS = [
    { id: 1, title: 'Sprint retro', summary: 'team ceremony', owner_id: 'u1', pinned: true },
    { id: 2, title: 'Roadmap', summary: 'q3 planning', owner_id: 'u2', shared: true },
    { id: 3, title: 'Flowchart', summary: 'login FLOW', owner_id: 'u1' },
    { title: 'no id' },
];

test('the four ownership filters are exposed and ids are bounded', () => {
    assert.deepEqual(BOARD_OWNERSHIP_FILTERS.map((filter) => filter.id), ['all', 'mine', 'shared', 'pinned']);
    assert.equal(normalizeOwnership('mine'), 'mine');
    assert.equal(normalizeOwnership('bogus'), 'all');
});

test('filterBoards matches title and summary case-insensitively', () => {
    assert.deepEqual(filterBoards(BOARDS).map((board) => board.id), [1, 2, 3]);
    assert.deepEqual(filterBoards(BOARDS, { search: 'SPRINT' }).map((board) => board.id), [1]);
    assert.deepEqual(filterBoards(BOARDS, { search: 'flow' }).map((board) => board.id), [3]);
    assert.deepEqual(filterBoards(BOARDS, { search: 'team ceremony' }).map((board) => board.id), [1]);
    assert.deepEqual(filterBoards(BOARDS, { search: 'nothing' }), []);
});

test('filterBoards applies ownership filters after text search', () => {
    assert.deepEqual(filterBoards(BOARDS, { ownership: 'mine', currentUserId: 'u1' }).map((b) => b.id), [1, 3]);
    assert.deepEqual(filterBoards(BOARDS, { ownership: 'mine', currentUserId: 1 }), [], '1 is not owner u1');
    assert.deepEqual(
        filterBoards([{ id: 9, title: 'Numeric owner', owner_id: 7 }], { ownership: 'mine', currentUserId: '7' })
            .map((b) => b.id),
        [9],
        'numeric ids compare as strings',
    );
    assert.deepEqual(filterBoards(BOARDS, { ownership: 'mine' }), []);
    assert.deepEqual(filterBoards(BOARDS, { ownership: 'shared' }).map((b) => b.id), [2]);
    assert.deepEqual(filterBoards(BOARDS, { ownership: 'pinned' }).map((b) => b.id), [1]);
    assert.deepEqual(
        filterBoards(BOARDS, { search: 'flow', ownership: 'mine', currentUserId: 'u1' }).map((b) => b.id),
        [3],
    );
});

test('renderBoardSearch renders input and select and fires callbacks', () => {
    const searches = [];
    const ownership = [];
    const root = renderBoardSearch({
        search: 'retro',
        ownership: 'shared',
        onSearch: (value) => searches.push(value),
        onOwnership: (value) => ownership.push(value),
    });
    const input = root.querySelector('input.plexiboard-search-input');
    const select = root.querySelector('select.plexiboard-ownership');
    assert.equal(input.value, 'retro');
    assert.equal(select.value, 'shared');
    assert.equal(select.querySelectorAll('option').length, 4);
    input.value = 'road';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    select.value = 'pinned';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.deepEqual(searches, ['road']);
    assert.deepEqual(ownership, ['pinned']);
});

test('Escape clears the search field and renderBoardSearchStatus announces counts', () => {
    const searches = [];
    const root = renderBoardSearch({ search: 'x', onSearch: (v) => searches.push(v) });
    const input = root.querySelector('input');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(input.value, '');
    assert.deepEqual(searches, ['']);
    const status = renderBoardSearchStatus(2);
    assert.equal(status.textContent, '2 boards');
    assert.equal(status.getAttribute('aria-live'), 'polite');
});
