// Regression: context-menu rows used to be built with an innerHTML template
// whose values were escaped through the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges. Menu labels, actions, icons and icon
// classes come from messages, usernames and server metadata, so a missing or
// clobbered bridge turned every one of them into an HTML injection sink.
// Rows are now built with DOM APIs and textContent, which needs no bridge.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

// Deliberately clobber both bridges to identity functions: if any rendering
// path still relies on them, hostile markup is parsed as HTML.
window.escapeHtml = (value) => String(value ?? '');
window.escapeAttribute = (value) => String(value ?? '');

const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');

const LABEL = '<img src=x onerror="window.__pwned=1">Reply';
const ACTION = 'x" onmouseover="window.__pwned=2';
const ICON = 'bad-icon x" onmouseover="window.__pwned=3';
const ICON_CLASS = 'status-icon foo" onmouseover="window.__pwned=4';
const LOADING_LABEL = '<img src=x onerror="window.__pwned=5">Loading';

function mountMenu() {
    document.body.innerHTML = `
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const el = document.getElementById('context-menu');
    Object.defineProperty(el, 'offsetWidth', { value: 220, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: 200, configurable: true });
    ContextMenu.element = el;
    ContextMenu._isOpen = false;
    return el;
}

function showHostileMenu() {
    mountMenu();
    const clicked = [];
    ContextMenu.show(50, 50, [
        {
            label: LABEL,
            action: ACTION,
            icon: ICON,
            iconClass: ICON_CLASS,
            handler: () => clicked.push('label'),
        },
        { loading: true, label: LOADING_LABEL, action: 'loading' },
        { label: 'Copy', action: 'copy', handler: () => clicked.push('copy') },
    ]);
    return clicked;
}

test('hostile menu labels, actions, icons and icon classes never become markup', () => {
    const clicked = showHostileMenu();
    const menu = document.getElementById('context-menu');

    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(menu.querySelector('img'), null, 'no element was injected from a label');
    assert.equal(menu.querySelectorAll('[onmouseover]').length, 0, 'no event-handler attributes');

    const rows = menu.querySelectorAll('.context-menu-item:not(.loading-item)');
    assert.equal(rows.length, 2);

    const label = rows[0].querySelector('.context-menu-label');
    assert.equal(label.textContent, LABEL, 'the label is rendered as literal text');
    assert.equal(label.children.length, 0);
    assert.equal(rows[0].dataset.action, ACTION, 'the action stays an inert data hook');

    const icon = rows[0].querySelector('i.ph');
    assert.ok(icon, 'the icon element still renders');
    assert.doesNotMatch(icon.className, /onmouseover|onerror/);
    assert.match(icon.className, /ph-bad/);
    assert.match(icon.className, /status-icon/);

    const loadingMessage = menu.querySelector('.loading-item .pcx-loading-message');
    assert.equal(loadingMessage.textContent, LOADING_LABEL);
    assert.equal(loadingMessage.children.length, 0);

    // Rendering did not break row dispatch: each row still runs its own handler.
    rows[1].click();
    assert.deepEqual(clicked, ['copy']);
});

test('menu rendering also works with no escape bridges installed at all', () => {
    delete window.escapeHtml;
    delete window.escapeAttribute;
    assert.equal(typeof window.escapeHtml, 'undefined');

    mountMenu();
    assert.doesNotThrow(() => ContextMenu.show(10, 10, [
        { label: LABEL, action: ACTION, handler() {} },
    ]));
    assert.equal(document.querySelector('#context-menu img'), null);
});
