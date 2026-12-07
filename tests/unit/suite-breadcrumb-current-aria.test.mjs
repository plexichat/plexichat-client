// A11Y regression: updateBreadcrumb() rendered the current page with only the
// visual `.is-current` class, so assistive tech had no way to tell which crumb
// was the current location. The current crumb now carries aria-current="page".
// Scalar attribute assertions only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { updateBreadcrumb } = await import('../../src/js/suite/launcher/home-view.js');

function mountBreadcrumb() {
    document.body.innerHTML = '';
    const nav = document.createElement('nav');
    nav.id = 'plexisuite-breadcrumb';
    nav.setAttribute('aria-label', 'Suite navigation');
    const list = document.createElement('ol');
    list.className = 'plexisuite-breadcrumb-list';
    nav.appendChild(list);
    document.body.appendChild(nav);
    return { nav, list };
}

test('current suite breadcrumb exposes aria-current="page"', () => {
    const { list } = mountBreadcrumb();
    updateBreadcrumb([{ label: 'PlexiStash' }]);
    const crumbs = [...list.querySelectorAll('.plexisuite-breadcrumb-link')];
    assert.equal(crumbs.length, 2, 'Suite home link plus the current crumb');
    const current = list.querySelector('.plexisuite-breadcrumb-link.is-current');
    assert.ok(current, 'a current crumb is rendered');
    assert.equal(current.getAttribute('aria-current'), 'page');
});

test('nested trail keeps aria-current on the final crumb only', () => {
    const { list } = mountBreadcrumb();
    updateBreadcrumb([
        { label: 'PlexiStash', action: () => {} },
        { label: 'Collection' },
    ]);
    const current = list.querySelector('.plexisuite-breadcrumb-link.is-current');
    assert.equal(current.getAttribute('aria-current'), 'page');
    const links = [...list.querySelectorAll('a.plexisuite-breadcrumb-link')];
    assert.equal(links.length, 2);
    assert.equal(links.every((a) => !a.hasAttribute('aria-current')), true);
});
