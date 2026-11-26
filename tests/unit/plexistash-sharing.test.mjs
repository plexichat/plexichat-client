import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    PERMISSION_MATRIX,
    buildShareUrl,
    createShareLink,
    renderPermissionMatrix,
    readMatrixPermissions,
    renderShareSettings,
    renderShareLink,
} = await import('../../src/js/suite/apps/plexistash/sharing.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('buildShareUrl allowlists parameters and requires a token', () => {
    const url = buildShareUrl({
        origin: 'https://stash.example.com',
        itemId: '42',
        token: 'tok-123',
        password: true,
        expiresAt: 1700000000,
    });
    assert.ok(url.startsWith('https://stash.example.com/suite/stash/shared/42?'));
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get('token'), 'tok-123');
    assert.equal(parsed.searchParams.get('pw'), '1');
    assert.equal(parsed.searchParams.get('exp'), '1700000000');
    assert.equal(parsed.searchParams.has('evil'), false);

    assert.equal(buildShareUrl({ origin: 'https://x.test', itemId: '1' }), null, 'no token');
    assert.equal(buildShareUrl({ origin: 'javascript:alert(1)', itemId: '1', token: 't' }), null, 'unsafe origin');
});

test('createShareLink asks the grant API and reports failures without a url', async () => {
    let called = null;
    const ok = await createShareLink({
        itemId: 7,
        permissions: ['preview', 'download'],
        expiresIn: 60,
        passwordRequired: true,
        now: () => 1000,
        grant: async (id, body) => { called = [id, body]; return { token: 'abc' }; },
    });
    assert.equal(ok.error, null);
    assert.match(ok.url, /token=abc/);
    assert.equal(called[0], 7);
    assert.equal(called[1].subject_type, 'link');
    assert.deepEqual(called[1].permissions, ['preview', 'download']);
    assert.equal(called[1].password_required, true);

    const denied = await createShareLink({
        itemId: 7,
        grant: async () => ({ error: { message: 'no permission' } }),
    });
    assert.equal(denied.url, null);
    assert.match(denied.error, /no permission/);

    const missing = await createShareLink({ itemId: 7, grant: async () => ({}) });
    assert.match(missing.error, /token/i);

    const noPerms = await createShareLink({ itemId: 7, permissions: [], grant: async () => ({}) });
    assert.match(noPerms.error, /permission/i);
});

test('permission matrix renders tiers and reads checked permissions', () => {
    const matrix = renderPermissionMatrix(['preview', 'download']);
    assert.ok(matrix.querySelector('table'));
    assert.equal(matrix.querySelectorAll('tbody tr').length, PERMISSION_MATRIX.length);
    const boxes = matrix.querySelectorAll('.plexistash-share-permission');
    assert.ok(boxes.length > 0);
    const preview = matrix.querySelector('[data-permission="preview"][data-tier="viewer"]');
    assert.equal(preview.checked, true);
    const ownerOnly = matrix.querySelector('[data-permission="delete"][data-tier="owner"]');
    assert.ok(ownerOnly, 'owner-only capabilities remain available');
    assert.equal(matrix.querySelector('[data-permission="delete"][data-tier="viewer"]'), null);
    assert.deepEqual(readMatrixPermissions(matrix).sort(), ['download', 'preview'].sort());
});

test('share settings expose expiry and password toggles', () => {
    const settings = renderShareSettings({ expiresIn: 604800, passwordRequired: true });
    assert.equal(settings.element.querySelector('.plexistash-share-expiry').value, '604800');
    assert.equal(settings.element.querySelector('.plexistash-share-password-toggle').checked, true);
    assert.equal(settings.settings().expiresIn, 604800);
    assert.equal(settings.settings().passwordRequired, true);
});

test('renderShareLink is copyable and handles copy failures', () => {
    let copied = null;
    const node = renderShareLink('https://x.test/s?token=t', { onCopy: (u) => { copied = u; } });
    click(node.querySelector('.plexistash-share-copy'));
    assert.equal(copied, 'https://x.test/s?token=t');
    assert.equal(node.querySelector('input').value, 'https://x.test/s?token=t');
    const empty = renderShareLink(null);
    assert.match(empty.textContent, /no link/i);
});

test('workspace delegates sharing to the sharing module', async () => {
    const fs = await import('node:fs');
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /from '\.\/sharing\.js'/);
    assert.match(source, /createShareLink/);
    assert.match(source, /renderPermissionMatrix/);
});
