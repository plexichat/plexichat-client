// Usability/a11y regression: the "Manage Roles" modal renders the assignable
// roles as a set of checkboxes. Each checkbox had its own accessible name (see
// commit b4330b49), but the set itself sat in an unlabelled <div>, so screen
// reader users were never told what the group of choices was for. The set now
// exposes role="group" and points at the dialog heading with aria-labelledby.
//
// Scalar/boolean assertions only, no DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
win.escapeHtml = sanitize.escapeHtml;
win.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.getAvatarColor = () => '#5865f2';

globalThis.AppState = {
    currentServer: { id: 's1', owner_id: 'owner' },
    currentUser: { id: 'owner' },
    relationships: [],
    roles: {
        s1: [
            { id: 'r1', name: 'Moderator', color: '#ff0000', is_default: false },
            { id: 'r2', name: 'Helper', color: '#00ff00', is_default: false },
        ],
    },
    members: { s1: [] },
};
win.AppState = globalThis.AppState;

win.hasPermission = () => true;
win.renderSpinner = () => '<span class="spinner"></span>';
globalThis.renderMenuLoading = () => '<div class="loading">Loading roles...</div>';
win.showToast = () => {};
globalThis.showToast = win.showToast;
globalThis.PlexiAPI = {
    assignRole: async () => ({}),
    removeRole: async () => ({}),
};
win.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/members.js');

test('Manage Roles checkbox set is a labelled group', async () => {
    await win.openMemberRolesModal({ user_id: 'u1', username: 'alice', roles: [] });
    const group = document.getElementById('member-roles-list');

    assert.equal(group.querySelectorAll('input[type="checkbox"]').length >= 2, true,
        'the modal renders a set of role checkboxes');
    assert.equal(group.getAttribute('role') === 'group', true,
        'the checkbox set exposes group semantics');

    const labelledBy = group.getAttribute('aria-labelledby');
    assert.equal(typeof labelledBy === 'string' && labelledBy.length > 0, true,
        'the group has an aria-labelledby reference');
    const label = document.getElementById(labelledBy);
    assert.equal(!!label, true, 'the aria-labelledby target exists in the dialog');
    assert.equal(/roles/i.test(label.textContent || ''), true,
        'the group label tells SR users what the choices are for');
});
