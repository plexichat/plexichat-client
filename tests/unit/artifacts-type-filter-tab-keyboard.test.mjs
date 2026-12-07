/**
 * WCAG 2.1.1 regression for the artifacts type-filter tablist.
 *
 * The role="tablist" strip kept aria-selected in sync on click, but every
 * role="tab" button stayed in the document tab order and plain arrow keys did
 * nothing. A tablist must be one Tab stop whose active tab carries tabindex=0
 * and whose arrows / Home / End move focus and selection together.
 *
 * This is a different surface from the already-fixed emoji picker grid,
 * command palette, context menu and settings/voice toggles.
 * Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { currentUser: { id: 'u1' } };
win.AppState = globalThis.AppState;
win.hasPermission = () => false;
win.showToast = () => {};

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

const SRC = readFileSync(
    new URL('../../src/js/artifacts.js', import.meta.url), 'utf8',
);
const start = SRC.indexOf('function renderTypeFilter()');
assert.notEqual(start, -1, 'renderTypeFilter() not found');
const end = SRC.indexOf('function wireControls()', start);
assert.notEqual(end, -1, 'renderTypeFilter() end anchor not found');
const block = SRC.slice(start, end);

function render() {
    document.body.innerHTML =
        '<div id="artifacts-type-filter" class="artifacts-type-filter" role="tablist"></div>' +
        '<div id="artifacts-list"></div>';
    ArtifactsPane.init();
}
function tabs() {
    return [...document.querySelectorAll('#artifacts-type-filter .artifact-type-btn')];
}
function tabFor(type) {
    return tabs().find((b) => b.dataset.type === type);
}
function selected() {
    return tabs().filter((b) => b.getAttribute('aria-selected') === 'true')
        .map((b) => b.dataset.type).join(',');
}
function tabStops() {
    return tabs().filter((b) => b.getAttribute('tabindex') === '0')
        .map((b) => b.dataset.type).join(',');
}
function press(type, key) {
    const tab = tabFor(type);
    assert.ok(tab, 'tab exists: ' + type);
    tab.focus();
    tab.dispatchEvent(new win.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
    }));
}
function focusType() {
    return document.activeElement?.dataset?.type || '';
}

test('the tablist starts with exactly one tab stop on the selected tab', () => {
    render();
    assert.equal(selected(), 'all');
    assert.equal(tabStops(), 'all');
    for (const b of tabs()) {
        assert.equal(b.getAttribute('role'), 'tab');
    }
});

test('arrow keys move the tab stop and keep aria-selected in sync', () => {
    render();
    const second = tabs()[1].dataset.type;
    press('all', 'ArrowRight');
    assert.equal(selected(), second, 'ArrowRight selects the next type tab');
    assert.equal(tabStops(), second, 'only the newly selected tab is a Tab stop');
    assert.equal(focusType(), second, 'focus follows the new tab');
    press(second, 'ArrowLeft');
    assert.equal(selected(), 'all', 'ArrowLeft returns to the first tab');
    assert.equal(tabStops(), 'all');
});

test('Home and End jump to the first and last tabs', () => {
    render();
    const last = tabs()[tabs().length - 1].dataset.type;
    press('all', 'End');
    assert.equal(selected(), last);
    assert.equal(tabStops(), last);
    press(last, 'Home');
    assert.equal(selected(), 'all');
    assert.equal(tabStops(), 'all');
});

test('unrelated keys do not move the selection', () => {
    render();
    press('all', 'a');
    press('all', 'Escape');
    assert.equal(selected(), 'all');
    assert.equal(tabStops(), 'all');
});

test('the tab update path writes roving tabindex and binds arrow keys', () => {
    assert.equal(block.includes('all.setAttribute("tabindex", "0");'), true);
    assert.equal(block.includes('btn.setAttribute("tabindex", "-1");'), true);
    assert.equal(block.includes('b.setAttribute("tabindex", "-1");'), true);
    assert.equal(block.includes('btn.setAttribute("tabindex", "0");'), true);
    assert.equal(block.includes('btn.addEventListener("keydown", (event) => {'), true);
    assert.equal(block.includes('tabs[next].click();'), true);
    assert.equal((block.match(/setAttribute\("aria-selected"/g) || []).length, 4,
        'the existing single aria-selected write per tab path is preserved');
});
