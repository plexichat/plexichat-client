// Accessibility regression (WCAG 4.1.2): every modal opened through the shared
// openModal() helper gets role=dialog + aria-modal=true. The static app.html
// modals and the forced dialogs built in modal.js only carry a visible heading,
// so the helper must expose a non-empty accessible name. Attribute/scalar
// assertions only -- no DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://app.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.PlexiAPI = globalThis.PlexiAPI || {};

const { openModal, showForceUsernameChangeModal, showAccountSuspendedModal } = await import('../../src/js/ui/modal.js');

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

afterEach(resetDom);

function assertNamedDialog(modal, label) {
    assert.ok(modal, `${label}: modal exists`);
    assert.equal(modal.getAttribute('role'), 'dialog', `${label}: role=dialog`);
    assert.equal(modal.getAttribute('aria-modal'), 'true', `${label}: aria-modal=true`);
    const byLabel = modal.getAttribute('aria-label');
    const byRef = modal.getAttribute('aria-labelledby');
    assert.ok(byLabel || byRef, `${label}: has aria-label or aria-labelledby`);
    if (byRef) {
        const target = document.getElementById(byRef);
        assert.ok(target, `${label}: aria-labelledby target exists`);
        assert.ok(target.textContent.trim().length > 0, `${label}: accessible name is non-empty`);
    } else {
        assert.ok(byLabel.trim().length > 0, `${label}: aria-label is non-empty`);
    }
}

test('openModal names a static-style modal via its visible heading', () => {
    resetDom();
    const modal = document.createElement('div');
    modal.id = 'add-friend-modal';
    modal.className = 'modal hidden';
    modal.innerHTML = '<div class="modal-content"><div class="modal-header"><h2>Add Friend</h2></div></div>';
    document.body.appendChild(modal);

    openModal('add-friend-modal');

    assertNamedDialog(modal, 'add friend modal');
    const ref = modal.getAttribute('aria-labelledby');
    assert.match(document.getElementById(ref).textContent, /Add Friend/);
});

test('openModal names a modal whose heading already has an id', () => {
    resetDom();
    const modal = document.createElement('div');
    modal.id = 'create-channel-modal';
    modal.className = 'modal hidden';
    modal.innerHTML = '<div class="modal-content"><h2 id="channel-modal-title">Create Channel</h2></div>';
    document.body.appendChild(modal);

    openModal('create-channel-modal');

    assert.equal(modal.getAttribute('aria-labelledby'), 'channel-modal-title');
    assertNamedDialog(modal, 'create channel modal');
});

test('openModal falls back to a non-empty label when no heading exists', () => {
    resetDom();
    const modal = document.createElement('div');
    modal.id = 'user-profile-modal';
    modal.className = 'modal hidden';
    modal.innerHTML = '<div class="modal-content"><div class="profile-content"></div></div>';
    document.body.appendChild(modal);

    openModal('user-profile-modal');

    assert.equal(modal.getAttribute('aria-label'), 'user profile modal');
    assertNamedDialog(modal, 'user profile modal');
});

test('openModal preserves an explicit accessible name', () => {
    resetDom();
    const modal = document.createElement('div');
    modal.id = 'custom-named-modal';
    modal.className = 'modal hidden';
    modal.setAttribute('aria-label', 'Already named');
    modal.innerHTML = '<div class="modal-content"><h2>Ignored heading</h2></div>';
    document.body.appendChild(modal);

    openModal('custom-named-modal');

    assert.equal(modal.getAttribute('aria-label'), 'Already named');
    assert.equal(modal.hasAttribute('aria-labelledby'), false);
    assertNamedDialog(modal, 'custom named modal');
});

test('forced username and suspended dialogs expose a non-empty name', () => {
    resetDom();
    showForceUsernameChangeModal();
    assertNamedDialog(document.getElementById('force-username-change-modal'), 'forced username dialog');

    showAccountSuspendedModal('Under review');
    assertNamedDialog(document.getElementById('account-suspended-modal'), 'account suspended dialog');
});
