// Regression: the invite modal tab widget was click-only. Its tabs carried no
// ARIA tab semantics, no roving tabindex, and ignored arrow/Home/End keys, so
// keyboard users could not switch between the invite-code and friends panels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = { relationships: [], servers: [], roles: {} };
window.AppState = globalThis.AppState;

const { setupInviteModalTabs } = await import('../../src/js/modules/servers/parts/server-membership.js');

function mount() {
    document.body.innerHTML = `
        <div class="invite-modal">
            <button class="invite-tab active" data-tab="code" type="button">Invite Code</button>
            <button class="invite-tab" data-tab="friends" type="button">Friends</button>
            <div class="invite-tab-content active" id="invite-code-tab">code</div>
            <div class="invite-tab-content" id="invite-friends-tab">friends</div>
        </div>
    `;
}

function key(node, value) {
    node.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: value, bubbles: true, cancelable: true,
    }));
}

const activeTab = () => document.querySelector('.invite-tab.active')?.dataset.tab;
const activePanel = () => document.querySelector('.invite-tab-content.active')?.id;

test('invite modal tabs expose a roving tabindex with a single Tab stop', () => {
    mount();
    setupInviteModalTabs('server-1');
    const tabs = [...document.querySelectorAll('.invite-tab')];
    assert.equal(tabs[0].getAttribute('role'), 'tab', 'tabs expose the tab role');
    assert.equal(tabs[0].getAttribute('tabindex'), '0', 'active tab is the Tab stop');
    assert.equal(tabs[1].getAttribute('tabindex'), '-1', 'inactive tab is skipped by Tab');
    assert.equal(
        tabs[0].closest('.invite-modal').getAttribute('role'),
        'tablist',
        'the tab container is exposed as a tablist',
    );
});

test('ArrowRight/ArrowLeft move focus and activate adjacent invite tabs', () => {
    mount();
    setupInviteModalTabs('server-1');
    const tabs = [...document.querySelectorAll('.invite-tab')];
    tabs[0].focus();

    key(tabs[0], 'ArrowRight');
    assert.equal(activeTab(), 'friends', 'ArrowRight activates the next tab');
    assert.equal(activePanel(), 'invite-friends-tab', 'the matching panel is shown');
    assert.equal(document.activeElement, tabs[1], 'ArrowRight moves focus to the next tab');
    assert.equal(tabs[1].getAttribute('tabindex'), '0', 'new active tab becomes the Tab stop');
    assert.equal(tabs[1].getAttribute('aria-selected'), 'true', 'new active tab is selected');
    assert.equal(tabs[0].getAttribute('tabindex'), '-1', 'previous tab leaves the Tab order');

    key(tabs[1], 'ArrowLeft');
    assert.equal(activeTab(), 'code', 'ArrowLeft activates the previous tab');
    assert.equal(activePanel(), 'invite-code-tab', 'the matching panel is shown again');
    assert.equal(document.activeElement, tabs[0], 'ArrowLeft moves focus back');
});

test('invite tab arrows wrap and Home/End jump to the ends', () => {
    mount();
    setupInviteModalTabs('server-1');
    const tabs = [...document.querySelectorAll('.invite-tab')];
    tabs[0].focus();

    key(tabs[0], 'ArrowLeft');
    assert.equal(activeTab(), 'friends', 'ArrowLeft wraps from first to last');
    assert.equal(document.activeElement, tabs[1], 'focus wraps to the last tab');

    key(tabs[1], 'ArrowRight');
    assert.equal(activeTab(), 'code', 'ArrowRight wraps from last to first');

    key(tabs[0], 'End');
    assert.equal(activeTab(), 'friends', 'End selects the last tab');
    key(tabs[1], 'Home');
    assert.equal(activeTab(), 'code', 'Home selects the first tab');
});
