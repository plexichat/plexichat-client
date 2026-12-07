/**
 * PlexiStash collection breadcrumb - assistive-tech trail semantics.
 *
 * renderStashBreadcrumb() emitted a labelled <nav> with an aria-hidden
 * separator, but the crumbs were bare siblings (no ordered list) and the
 * active collection used aria-current="location" instead of "page". The
 * trail now exposes <ol>/<li> structure and marks the current crumb with
 * aria-current="page". Plain stub DOM + scalar/attribute assertions only;
 * no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function makeElement(tagName) {
    const attrs = Object.create(null);
    const children = [];
    return {
        tagName: String(tagName).toUpperCase(),
        className: '',
        textContent: '',
        children,
        type: '',
        setAttribute(key, value) { attrs[key] = String(value); },
        getAttribute(key) { return Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null; },
        hasAttribute(key) { return Object.prototype.hasOwnProperty.call(attrs, key); },
        appendChild(child) { children.push(child); return child; },
        addEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
    };
}

const stubDocument = {
    createElement: makeElement,
    body: makeElement('body'),
    documentElement: makeElement('html'),
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getElementById() { return null; },
};
globalThis.document = stubDocument;
globalThis.window = { document: stubDocument, addEventListener() {}, removeEventListener() {} };

const { renderStashBreadcrumb } = await import('../../src/js/suite/apps/plexistash/stash-home.js');

function trail() {
    return renderStashBreadcrumb({
        collections: [{ id: 'c1', name: 'Photos' }],
        activeCollectionId: 'c1',
    });
}

function descendants(node, tagName) {
    const found = [];
    const visit = (parent) => {
        for (const child of parent.children || []) {
            if (child.tagName === tagName) found.push(child);
            visit(child);
        }
    };
    visit(node);
    return found;
}

function byClass(node, className) {
    const found = [];
    const visit = (parent) => {
        for (const child of parent.children || []) {
            if (String(child.className || '').split(/\s+/).includes(className)) found.push(child);
            visit(child);
        }
    };
    visit(node);
    return found;
}

test('breadcrumb trail is a labelled nav containing one ordered list', () => {
    const nav = trail();
    assert.equal(nav.tagName, 'NAV');
    assert.equal(nav.getAttribute('aria-label'), 'Collection path');
    const lists = descendants(nav, 'OL');
    assert.equal(lists.length, 1);
    assert.equal(descendants(nav, 'UL').length, 0);
    const items = descendants(lists[0], 'LI');
    assert.equal(items.length, 3);
    assert.equal(items.every((li) => li.tagName === 'LI'), true);
});

test('current crumb carries aria-current="page" and no other crumb does', () => {
    const nav = trail();
    const current = byClass(nav, 'plexistash-breadcrumb-current');
    assert.equal(current.length, 1);
    assert.equal(current[0].getAttribute('aria-current'), 'page');
    assert.equal(current[0].textContent, 'Photos');
    const marked = [];
    const visit = (parent) => {
        for (const child of parent.children || []) {
            if (child.getAttribute('aria-current') === 'page') marked.push(child);
            visit(child);
        }
    };
    visit(nav);
    assert.equal(marked.length, 1);
    assert.equal(marked[0], current[0]);
});

test('separator is hidden from assistive tech', () => {
    const nav = trail();
    const separator = byClass(nav, 'plexistash-breadcrumb-separator');
    assert.equal(separator.length, 1);
    assert.equal(separator[0].textContent, '/');
    assert.equal(separator[0].getAttribute('aria-hidden'), 'true');
    const separatorItem = byClass(nav, 'plexistash-breadcrumb-item')[1];
    assert.equal(separatorItem.getAttribute('aria-hidden'), 'true');
});
