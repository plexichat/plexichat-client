import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// `showElementLoading` appends a visible `.pcx-loading-overlay` block into the
// container and sets `data-loading="true"`. `hideElementLoading` used to remove
// only the flag, and nothing in the client styles or queries `[data-loading]`,
// so the spinner it had just added stayed in the DOM: a section that cleared
// its loading state without rewriting the container (the suite's failed-section
// path, which must not leave a stale spinner) kept showing it.

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.escapeHtml = (value) => String(value);

const { showElementLoading, hideElementLoading } = await import('../../src/js/ui/dom-loading.js');

function mountContainer() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.id = 'roles-list';
    document.body.appendChild(container);
    return container;
}

test('showElementLoading flags the container and appends one overlay', () => {
    const container = mountContainer();

    showElementLoading(container, 'Loading roles...');

    assert.equal(container.getAttribute('data-loading'), 'true');
    assert.equal(container.querySelectorAll('.pcx-loading-overlay').length, 1);
});

test('hideElementLoading takes the spinner back out, not just the flag', () => {
    const container = mountContainer();
    showElementLoading(container, 'Loading roles...');

    hideElementLoading(container);

    assert.equal(container.getAttribute('data-loading'), null);
    assert.equal(
        container.querySelector('.pcx-loading-overlay'),
        null,
        'a cleared loading state must not leave its overlay in the container',
    );
});

test('hideElementLoading clears an overlay rendered as markup too', () => {
    const container = mountContainer();
    container.innerHTML =
        '<div class="skeleton-loading-overlay pcx-loading-overlay">Loading...</div>';

    hideElementLoading(container);

    assert.equal(container.querySelector('.pcx-loading-overlay'), null);
});

test('hideElementLoading leaves ordinary content alone', () => {
    const container = mountContainer();
    container.innerHTML = '<span class="row">Alice</span>';

    hideElementLoading(container);

    assert.equal(container.querySelector('.row')?.textContent, 'Alice');
});
