// Regression: the friend modal tab widget was click-only. Its tabs carried no
// ARIA tab semantics, no roving tabindex, and ignored arrow/Home/End keys, so
// keyboard users could not switch between the search, scan and QR panels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = { relationships: [], servers: [], roles: {} };
window.AppState = globalThis.AppState;
globalThis.cancelAnimationFrame = () => {};

const { initFriendModalTabs } = await import('../../src/js/friends/index.js');

function mount() {
    document.body.innerHTML = `
        <div class="friend-modal">
            <div class="friend-modal-tabs">
                <button class="friend-tab active" data-tab="search" type="button">Search</button>
                <button class="friend-tab" data-tab="scan" type="button">Scan QR</button>
                <button class="friend-tab" data-tab="qr" type="button">My QR Code</button>
            </div>
            <div class="friend-tab-content active" id="friend-search-tab">search</div>
            <div class="friend-tab-content" id="friend-scan-tab">scan</div>
            <div class="friend-tab-content" id="friend-qr-tab">qr</div>
        </div>
    `;
}

function key(node, value) {
    node.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: value, bubbles: true, cancelable: true,
    }));
}

const activeTab = () => document.querySelector('.friend-tab.active')?.dataset.tab;
const activePanel = () => document.querySelector('.friend-tab-content.active')?.id;

// Scalar/boolean probe: the pre-fix, click-only widget fails this assertion.
test('friend modal tabs expose ARIA tab semantics and a roving tabindex', () => {
    mount();
    initFriendModalTabs();
    const tabs = [...document.querySelectorAll('.friend-tab')];
    const hasKeyboardNav = Boolean(
        tabs[0].getAttribute('role') === 'tab' &&
        tabs[0].getAttribute('tabindex') === '0' &&
        tabs[1].getAttribute('tabindex') === '-1' &&
        tabs[2].getAttribute('tabindex') === '-1' &&
        tabs[0].closest('.friend-modal-tabs').getAttribute('role') === 'tablist' &&
        document.getElementById('friend-search-tab').getAttribute('role') === 'tabpanel',
    );
    assert.equal(hasKeyboardNav, true, 'friend tabs must be an ARIA tab widget with roving tabindex');
});

test('ArrowRight/ArrowLeft move focus and activate adjacent friend tabs', () => {
    mount();
    initFriendModalTabs();
    const tabs = [...document.querySelectorAll('.friend-tab')];
    tabs[0].focus();

    key(tabs[0], 'ArrowRight');
    assert.equal(activeTab(), 'scan', 'ArrowRight activates the next tab');
    assert.equal(activePanel(), 'friend-scan-tab', 'the matching panel is shown');
    assert.equal(document.activeElement, tabs[1], 'ArrowRight moves focus to the next tab');
    assert.equal(tabs[1].getAttribute('tabindex'), '0', 'new active tab becomes the Tab stop');
    assert.equal(tabs[1].getAttribute('aria-selected'), 'true', 'new active tab is selected');
    assert.equal(tabs[0].getAttribute('tabindex'), '-1', 'previous tab leaves the Tab order');

    key(tabs[1], 'ArrowLeft');
    assert.equal(activeTab(), 'search', 'ArrowLeft activates the previous tab');
    assert.equal(activePanel(), 'friend-search-tab', 'the matching panel is shown again');
    assert.equal(document.activeElement, tabs[0], 'ArrowLeft moves focus back');
});

test('friend tab arrows wrap and Home/End jump to the ends', () => {
    mount();
    initFriendModalTabs();
    const tabs = [...document.querySelectorAll('.friend-tab')];
    tabs[0].focus();

    key(tabs[0], 'ArrowLeft');
    assert.equal(activeTab(), 'qr', 'ArrowLeft wraps from first to last');
    assert.equal(document.activeElement, tabs[2], 'focus wraps to the last tab');

    key(tabs[2], 'ArrowRight');
    assert.equal(activeTab(), 'search', 'ArrowRight wraps from last to first');

    key(tabs[0], 'End');
    assert.equal(activeTab(), 'qr', 'End selects the last tab');
    key(tabs[2], 'Home');
    assert.equal(activeTab(), 'search', 'Home selects the first tab');
});
