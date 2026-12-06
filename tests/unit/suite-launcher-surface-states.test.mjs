import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.document = window.document;

const {
    renderEmptyState,
    renderLoadingState,
    renderErrorState,
    renderSurfaceState,
    createAnnouncer,
    SURFACE_STATES,
} = await import('../../src/js/suite/launcher/surface-states.js');

test('empty state has status role, copy and an actionable CTA', () => {
    let clicked = 0;
    const el = renderEmptyState({
        title: 'No items', detail: 'Upload one to begin.',
        actionLabel: 'Upload files', onAction: () => { clicked += 1; },
    });
    assert.equal(el.dataset.surfaceState, 'empty');
    assert.equal(el.getAttribute('role'), 'status');
    assert.equal(el.querySelector('.plexisuite-surface-title').textContent, 'No items');
    const button = el.querySelector('button');
    assert.equal(button.textContent, 'Upload files');
    button.click();
    assert.equal(clicked, 1);
});

test('loading state is aria-busy and error state is an assertive alert with Retry', () => {
    const loading = renderLoadingState({ message: 'Fetching documents…' });
    assert.equal(loading.getAttribute('aria-busy'), 'true');
    assert.equal(loading.getAttribute('role'), 'status');
    assert.match(loading.querySelector('.plexisuite-surface-detail').textContent, /Fetching/);

    let retried = 0;
    const error = renderErrorState({ detail: 'Offline', onAction: () => { retried += 1; } });
    assert.equal(error.getAttribute('role'), 'alert');
    assert.equal(error.querySelector('button').textContent, 'Retry');
    error.querySelector('button').click();
    assert.equal(retried, 1);
});

test('renderSurfaceState dispatches and replaces container content', () => {
    const host = window.document.createElement('div');
    host.appendChild(window.document.createElement('p'));
    const el = renderSurfaceState(host, 'error', { detail: 'Boom' });
    assert.equal(host.children.length, 1);
    assert.equal(el.getAttribute('role'), 'alert');
    assert.equal(renderSurfaceState(host, 'loading').dataset.surfaceState, 'loading');
    assert.deepEqual([...SURFACE_STATES], ['empty', 'loading', 'error']);
});

test('createAnnouncer is aria-live, speaks latest status and can be cleared', () => {
    const announcer = createAnnouncer({ politeness: 'assertive' });
    assert.equal(announcer.element.getAttribute('aria-live'), 'assertive');
    assert.equal(announcer.element.getAttribute('aria-atomic'), 'true');
    announcer.announce('3 items loaded');
    assert.equal(announcer.element.textContent, '3 items loaded');
    announcer.announce('3 items loaded');
    assert.equal(announcer.element.textContent, '3 items loaded');
    announcer.announce('Load failed');
    assert.equal(announcer.element.textContent, 'Load failed');
    announcer.clear();
    assert.equal(announcer.element.textContent, '');
});
