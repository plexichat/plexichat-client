// Regression: the invite modal rewired its tabs by cloning each node and
// replacing the original, but the click handler kept iterating the ORIGINAL
// (now detached) NodeList to clear `active`. Switching tabs therefore left the
// previously selected clone still wearing `active`, so two tabs were announced
// and highlighted at once. Assertions are scalar / boolean only (counts and a
// dataset string) -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = { relationships: [], servers: [], roles: {} };
window.AppState = globalThis.AppState;
window.location = window.location;

const { setupInviteModalTabs } = await import('../../src/js/modules/servers/parts/server-membership.js');

function mount() {
    document.body.innerHTML = `
        <div class="invite-modal">
            <button class="invite-tab active" data-tab="code">Invite Code</button>
            <button class="invite-tab" data-tab="friends">Friends</button>
            <div class="invite-tab-content active" id="invite-code-tab">code</div>
            <div class="invite-tab-content" id="invite-friends-tab">friends</div>
        </div>
    `;
    // No #friends-invite-list: loadFriendsForInvite returns early, keeping this
    // test about tab state only (no fetch / loading-spinner dependency).
}

const activeTabs = () => [...document.querySelectorAll('.invite-tab.active')];
const activePanels = () => [...document.querySelectorAll('.invite-tab-content.active')];
const clickTab = (name) => document.querySelector(`.invite-tab[data-tab="${name}"]`).click();

test('switching invite tabs leaves exactly one active tab and one active panel', () => {
    mount();
    setupInviteModalTabs('server-1');

    assert.equal(activeTabs().length, 1, 'baseline: one tab active after setup');
    assert.equal(activeTabs()[0].dataset.tab, 'code', 'baseline: code tab active');

    // Switch to Friends. The old handler cleared `active` on detached clones,
    // so the code clone stayed active -- two tabs highlighted at once.
    clickTab('friends');
    assert.equal(activeTabs().length, 1, 'after switching to friends only one tab is active');
    assert.equal(activeTabs()[0].dataset.tab, 'friends', 'friends tab is the active one');
    assert.equal(activePanels().length, 1, 'only one panel is active');
    assert.equal(activePanels()[0].id, 'invite-friends-tab', 'friends panel is active');

    // Switch back to Code: still exactly one active tab.
    clickTab('code');
    assert.equal(activeTabs().length, 1, 'after switching back only one tab is active');
    assert.equal(activeTabs()[0].dataset.tab, 'code', 'code tab is active again');
    assert.equal(activePanels().length, 1, 'only one panel is active again');
    assert.equal(activePanels()[0].id, 'invite-code-tab', 'code panel is active again');
});
