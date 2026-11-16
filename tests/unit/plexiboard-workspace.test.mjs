/**
 * PlexiBoard workspace: a real route (never a modal) with title, back and share
 * controls, scoped loading, and the whiteboard adapter attachment.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
window.escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]
));
globalThis.window = window;
globalThis.document = window.document;

const {
    boardWorkspaceRoute,
    isModalBoardRoute,
    mountBoardWorkspace,
    renderBoardWorkspace,
    setBoardWorkspaceLoading,
} = await import('../../src/js/suite/apps/plexiboard/workspace.js');

test('boardWorkspaceRoute is a suite artifact route, never a modal', () => {
    const route = boardWorkspaceRoute(42, { serverId: 7 });
    assert.match(route, /^#app=plexiboard&artifact=42&server=7$/);
    assert.equal(isModalBoardRoute(route), false);
    assert.equal(isModalBoardRoute('#app=plexiboard&artifact=1&modal=1'), true);
});

test('renderBoardWorkspace shows title, back and share controls', () => {
    let backs = 0;
    let shared = 0;
    const root = renderBoardWorkspace({
        board: { id: 7, title: 'Retro', summary: 'Sprint retro', status: 'live' },
        onBack: () => { backs += 1; },
        onShare: () => { shared += 1; },
    });
    assert.equal(root.dataset.boardId, '7');
    assert.equal(root.dataset.route, 'board');
    assert.match(root.getAttribute('data-route-path'), /artifact=7/);
    assert.match(root.querySelector('.plexisuite-workspace-title-line').textContent, /Retro/);
    const buttons = [...root.querySelectorAll('button')];
    buttons.find((button) => /Back/.test(button.textContent)).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    buttons.find((button) => /Share/.test(button.textContent)).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(backs, 1);
    assert.equal(shared, 1);
    assert.ok(root.querySelector('.plexiboard-canvas-host'));
});

test('loading is scoped to the board host with aria-busy and a polite announcement', () => {
    const root = renderBoardWorkspace({ board: { id: 1, title: 'A' }, loading: true });
    const host = root.querySelector('.plexiboard-canvas-host');
    assert.equal(host.getAttribute('aria-busy'), 'true');
    assert.ok(host.querySelector('.pcx-loading-overlay'), 'spinner overlay inside the board host');
    assert.match(root.querySelector('.plexiboard-live').textContent, /Loading/);
    setBoardWorkspaceLoading(root, false);
    assert.equal(host.getAttribute('aria-busy'), 'false');
    assert.equal(host.querySelector('.pcx-loading-overlay'), null);
    assert.match(root.querySelector('.plexiboard-live').textContent, /ready/);
});

test('mountBoardWorkspace attaches the editor through the window adapter', () => {
    const calls = [];
    window.openWhiteboard = (board, options) => calls.push([board.id, options.attachTo?.className]);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const mounted = mountBoardWorkspace(container, { id: 3, title: 'Flow' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 3);
    assert.match(calls[0][1], /plexiboard-canvas-host/);
    assert.equal(mounted.host.getAttribute('aria-busy'), 'false');
    assert.equal(container.classList.contains('plexiboard-workspace-container'), true);
    container.remove();
    delete window.openWhiteboard;
});

test('mountBoardWorkspace degrades gracefully when the adapter is missing', () => {
    let errors = 0;
    const container = document.createElement('div');
    const mounted = mountBoardWorkspace(container, { id: 4 }, { onError: () => { errors += 1; } });
    assert.ok(mounted.host.querySelector('.plexiboard-workspace-notice'));
    assert.equal(errors, 1);
});
