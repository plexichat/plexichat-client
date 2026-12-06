/**
 * Launcher file/workbook pagination a11y: the page nav is rebuilt with
 * innerHTML = '' on every page change, so its inline aria-live label was
 * destroyed and recreated with text already in place -- assistive tech does
 * not announce a region's initial contents. Page changes now go through one
 * persistent polite region on document.body, updated only when the copy
 * actually changes. Plain stub DOM + scalar/attribute assertions only; no
 * happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function makeElement(tagName) {
    const attrs = Object.create(null);
    const children = [];
    const listeners = Object.create(null);
    return {
        tagName: String(tagName).toUpperCase(),
        className: '',
        textContent: '',
        type: '',
        id: '',
        disabled: false,
        children,
        dataset: Object.create(null),
        setAttribute(key, value) { attrs[key] = String(value); },
        getAttribute(key) { return Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null; },
        hasAttribute(key) { return Object.prototype.hasOwnProperty.call(attrs, key); },
        removeAttribute(key) { delete attrs[key]; },
        appendChild(child) { children.push(child); return child; },
        addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
        click() { (listeners.click || []).forEach((fn) => fn()); },
        querySelector() { return null; },
        querySelectorAll() { return []; },
    };
}

function makeDocument() {
    const doc = {
        body: makeElement('body'),
        documentElement: makeElement('html'),
        createElement: makeElement,
        addEventListener() {},
        removeEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
    };
    doc.getElementById = (id) => {
        const visit = (node) => {
            for (const child of node.children || []) {
                if (child.id === id) return child;
                const found = visit(child);
                if (found) return found;
            }
            return null;
        };
        return visit(doc.body);
    };
    return doc;
}

const doc = makeDocument();
globalThis.document = doc;
globalThis.window = { document: doc, addEventListener() {}, removeEventListener() {} };

const { renderPagination, announcePageChange } =
    await import('../../src/js/suite/launcher/pagination.js');

function walk(node, out = []) {
    for (const child of node.children || []) {
        out.push(child);
        walk(child, out);
    }
    return out;
}

function byClass(node, className) {
    return walk(node).filter((child) => String(child.className || '').split(/\s+/).includes(className));
}

test('page controls keep labelled nav, accessible names, bounds and aria-current', () => {
    const nav = renderPagination({ page: 1, pageCount: 3, onPage() {} });
    assert.equal(nav.tagName, 'NAV');
    assert.equal(nav.getAttribute('aria-label'), 'Item list pages');
    const buttons = byClass(nav, 'plexisuite-page-btn');
    assert.equal(buttons.length, 2);
    assert.equal(buttons[0].tagName, 'BUTTON');
    assert.equal(buttons[0].type, 'button');
    assert.equal(buttons[0].textContent, 'Previous');
    assert.equal(buttons[0].disabled, false);
    assert.equal(buttons[1].tagName, 'BUTTON');
    assert.equal(buttons[1].textContent, 'Next');
    assert.equal(buttons[1].disabled, false);
    const label = byClass(nav, 'plexisuite-page-label')[0];
    assert.equal(label.getAttribute('aria-current'), 'page');
    assert.equal(label.textContent, 'Page 2 of 3');
    assert.equal(label.hasAttribute('aria-live'), false, 'no duplicate inline live region');

    const first = renderPagination({ page: 0, pageCount: 1 });
    const firstButtons = byClass(first, 'plexisuite-page-btn');
    assert.equal(firstButtons[0].disabled, true, 'prev disabled on first page');
    assert.equal(firstButtons[1].disabled, true, 'next disabled on last page');
});

test('page changes use exactly one persistent polite region and do not repeat', () => {
    renderPagination({ page: 0, pageCount: 3 });
    const region = doc.getElementById('plexisuite-page-announcer');
    assert.ok(region, 'persistent announcer attached to the document');
    assert.equal(region.tagName, 'DIV');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.textContent, 'Page 1 of 3');

    renderPagination({ page: 1, pageCount: 3 });
    assert.equal(doc.getElementById('plexisuite-page-announcer'), region, 'repaint does not add a second region');
    assert.equal(region.textContent, 'Page 2 of 3');

    assert.equal(announcePageChange(1, 3), true);
    assert.equal(region.textContent, 'Page 2 of 3', 'identical copy is not re-announced');
    assert.equal(walk(doc.body).filter((n) => n.id === 'plexisuite-page-announcer').length, 1);
});
