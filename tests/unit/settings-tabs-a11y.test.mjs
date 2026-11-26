// The settings navigation switches in-page panels like a tab widget, but it
// was built from bare <a> links with only an `active` class / `aria-current`
// ("page"). Screen readers were told these were navigation links, not tabs,
// got no `aria-selected` state, no tab/panel relationship, and keyboard users
// had to Tab through every link and press Enter -- no arrow-key tab navigation.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const { setupNavigation } = await import('../../src/js/settings/navigation.js');

function buildDom() {
    // Reset any hash pushed by a previous test so setupNavigation's deep-link
    // restore always starts from the first section.
    win.location.hash = '';
    document.body.innerHTML = `
        <nav class="settings-nav">
            <div class="nav-section">
                <h4>User</h4>
                <a href="#account" class="active" data-section="account">My Account</a>
                <a href="#profile" data-section="profile">Profile</a>
                <a href="#security" data-section="security">Security</a>
            </div>
        </nav>
        <div id="account-section" class="settings-section active">account</div>
        <div id="profile-section" class="settings-section">profile</div>
        <div id="security-section" class="settings-section">security</div>
    `;
}

test('settings navigation exposes ARIA tablist / tab / tabpanel semantics', () => {
    buildDom();
    setupNavigation();

    const nav = document.querySelector('.settings-nav');
    const links = [...document.querySelectorAll('.settings-nav a[data-section]')];

    assert.equal(nav.getAttribute('role'), 'tablist', 'nav is a tablist');
    assert.ok(nav.getAttribute('aria-label'), 'tablist has an accessible name');
    for (const link of links) {
        assert.equal(link.getAttribute('role'), 'tab', `${link.dataset.section} is a tab`);
        assert.equal(
            link.getAttribute('aria-controls'),
            `${link.dataset.section}-section`,
            'tab points at its panel',
        );
        const panel = document.getElementById(`${link.dataset.section}-section`);
        assert.equal(panel.getAttribute('role'), 'tabpanel', 'panel is a tabpanel');
        assert.equal(panel.getAttribute('aria-labelledby'), link.id, 'panel labelled by its tab');
    }
});

test('settings tabs expose exactly one selected tab and a roving Tab stop', () => {
    buildDom();
    setupNavigation();
    const links = [...document.querySelectorAll('.settings-nav a[data-section]')];

    const selected = links.filter((l) => l.getAttribute('aria-selected') === 'true');
    assert.equal(selected.length, 1, 'exactly one tab is selected');
    assert.equal(selected[0].dataset.section, 'account', 'active tab from markup is selected');
    assert.equal(
        links.find((l) => l.dataset.section === 'account').tabIndex,
        0,
        'selected tab is the single Tab stop',
    );
    assert.equal(
        links.find((l) => l.dataset.section === 'profile').tabIndex,
        -1,
        'unselected tabs are out of the tab order',
    );
});

test('arrow / Home keys move focus and selection between settings tabs', () => {
    buildDom();
    setupNavigation();
    const links = [...document.querySelectorAll('.settings-nav a[data-section]')];
    const account = links.find((l) => l.dataset.section === 'account');
    const profile = links.find((l) => l.dataset.section === 'profile');

    account.focus();
    account.dispatchEvent(new win.KeyboardEvent('keydown', {
        key: 'ArrowDown', bubbles: true, cancelable: true,
    }));

    assert.equal(document.activeElement === profile, true, 'ArrowDown focuses the next tab');
    assert.equal(profile.getAttribute('aria-selected'), 'true', 'next tab is selected');
    assert.equal(account.getAttribute('aria-selected'), 'false', 'previous tab is deselected');
    assert.equal(
        document.getElementById('profile-section').classList.contains('active'),
        true,
        'next panel is shown',
    );

    profile.dispatchEvent(new win.KeyboardEvent('keydown', {
        key: 'Home', bubbles: true, cancelable: true,
    }));
    assert.equal(document.activeElement === account, true, 'Home focuses the first tab');
    assert.equal(account.getAttribute('aria-selected'), 'true', 'first tab is selected again');
});

test('clicking a settings tab keeps ARIA state and panels in sync', () => {
    buildDom();
    setupNavigation();
    const account = document.querySelector('.settings-nav a[data-section="account"]');
    const security = document.querySelector('.settings-nav a[data-section="security"]');

    security.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.equal(security.getAttribute('aria-selected'), 'true', 'clicked tab is selected');
    assert.equal(account.getAttribute('aria-selected'), 'false', 'previous tab is deselected');
    assert.equal(
        document.getElementById('security-section').classList.contains('active'),
        true,
        'clicked tab panel is shown',
    );
    assert.equal(
        document.getElementById('account-section').classList.contains('active'),
        false,
        'previous panel is hidden',
    );
});
