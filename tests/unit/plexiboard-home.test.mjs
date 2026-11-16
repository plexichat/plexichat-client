/**
 * PlexiBoard home: board normalization, the recent/pinned/shared grouping, and
 * the home cards + empty state. Pure logic is checked directly; the DOM checks
 * run under happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    boardTimestamp,
    groupBoards,
    hasAnyBoards,
    normalizeBoard,
    renderBoardCard,
    renderBoardEmptyState,
    renderBoardHome,
} = await import('../../src/js/suite/apps/plexiboard/index.js');

const RAW = [
    { id: 1, title: 'Sprint retro', updated_at: 3_000, pinned: true, shared_with: ['u2'] },
    { id: 2, title: 'Roadmap', updated_at: 1_000, scope: 'server' },
    { id: 3, title: 'Flowchart', updated_at: 2_000, is_shared: true, owner_id: 'u9' },
    { title: 'No id' },
];

test('normalizeBoard maps loose artifact fields and drops unaddressable rows', () => {
    assert.equal(normalizeBoard(null), null);
    assert.equal(normalizeBoard({ title: 'x' }), null);
    const board = normalizeBoard(RAW[0]);
    assert.equal(board.id, 1);
    assert.equal(board.title, 'Sprint retro');
    assert.equal(board.pinned, true);
    assert.equal(board.shared, true);
    assert.equal(board.updatedAt, 3_000);
    assert.equal(normalizeBoard({ id: 5 }).title, 'Untitled board');
});

test('boardTimestamp accepts epochs, numeric strings and ISO dates', () => {
    assert.equal(boardTimestamp(500), 500);
    assert.equal(boardTimestamp('750'), 750);
    assert.ok(boardTimestamp('2026-01-01T00:00:00Z') > 0);
    assert.equal(boardTimestamp(null), 0);
    assert.equal(boardTimestamp('not-a-date'), 0);
});

test('groupBoards splits recent/pinned/shared and sorts recent newest first', () => {
    const groups = groupBoards(RAW);
    assert.deepEqual(groups.recent.map((board) => board.id), [1, 3, 2]);
    assert.deepEqual(groups.pinned.map((board) => board.id), [1]);
    assert.deepEqual(groups.shared.map((board) => board.id), [1, 3]);
    assert.equal(hasAnyBoards(groups), true);
    assert.equal(hasAnyBoards(groupBoards([])), false);
    assert.equal(hasAnyBoards(groupBoards([{ title: 'no id' }])), false);
});

test('renderBoardCard opens the board and toggles pin through callbacks', () => {
    const opened = [];
    const toggled = [];
    const card = renderBoardCard(normalizeBoard(RAW[0]), {
        onOpen: (board) => opened.push(board.id),
        onTogglePin: (board) => toggled.push(board.id),
    });
    assert.equal(card.dataset.boardId, '1');
    card.querySelector('.plexiboard-card-main').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    card.querySelector('.plexiboard-card-pin').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(opened, [1]);
    assert.deepEqual(toggled, [1]);
    assert.ok(card.querySelector('.plexiboard-card-shared'), 'shared badge rendered');
});

test('renderBoardEmptyState only offers create when allowed', () => {
    let created = 0;
    const empty = renderBoardEmptyState({ canCreate: true, onCreate: () => { created += 1; } });
    const btn = empty.querySelector('button');
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(created, 1);
    assert.equal(renderBoardEmptyState({ canCreate: false, onCreate: () => {} }).querySelector('button'), null);
});

test('renderBoardHome renders three sections and an empty state', () => {
    const home = renderBoardHome({ boards: RAW });
    assert.equal(home.dataset.app, 'plexiboard');
    const sections = home.querySelectorAll('.plexiboard-section');
    assert.deepEqual([...sections].map((section) => section.dataset.section), ['recent', 'pinned', 'shared']);
    assert.equal(sections[0].querySelectorAll('.plexiboard-card').length, 3);
    assert.equal(sections[1].querySelectorAll('.plexiboard-card').length, 1);
    assert.equal(sections[2].querySelectorAll('.plexiboard-card').length, 2);

    const emptyHome = renderBoardHome({ boards: [] });
    assert.ok(emptyHome.querySelector('.plexiboard-empty-state'));
    assert.equal(emptyHome.querySelector('.plexiboard-section'), null);
});
