// Accessibility regression (WCAG 1.3.1 / 2.4.6): in-app dialogs whose visible
// title is a styled <strong> must expose a real heading (native h1-h6 or
// role=heading) and name the dialog through aria-labelledby pointing at it.
// Assertions are scalar/attribute only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://app.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
    text: async () => '',
});
win.showToast = () => {};
win.renderSpinner = () => '<span class="skeleton"></span>';
win.confirm = () => false;

const { showPrompt } = await import('../../src/js/suite/apps/plexisum/workspace/panels.js');
const { installSharingPanels } = await import('../../src/js/suite/apps/plexisum/workspace/panels-sharing.js');
const { openStashViewer } = await import('../../src/js/suite/apps/plexistash/viewer.js');
const { mountStashWorkspace } = await import('../../src/js/suite/apps/plexistash/workspace.js');

function assertHeadingName(dialog, label) {
    assert.ok(dialog, `${label}: dialog exists`);
    assert.equal(dialog.getAttribute('aria-modal'), 'true', `${label}: aria-modal=true`);
    const id = dialog.getAttribute('aria-labelledby');
    assert.ok(id, `${label}: dialog has aria-labelledby`);
    const heading = document.getElementById(id);
    assert.ok(heading, `${label}: aria-labelledby target exists`);
    const tag = heading.tagName.toLowerCase();
    const role = heading.getAttribute('role');
    assert.equal(/^h[1-6]$/.test(tag) || role === 'heading', true,
        `${label}: target has heading semantics (tag=${tag}, role=${role})`);
    if (role === 'heading') {
        assert.ok(Number(heading.getAttribute('aria-level')) >= 2,
            `${label}: role=heading has aria-level >= 2`);
    }
    return heading;
}

test('PlexiSum in-app prompt dialog names itself through a real heading', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const promise = showPrompt({ root: host }, { title: 'Rename sheet', message: 'Choose a name' });
    const dialog = host.querySelector('[role="dialog"]');
    const heading = assertHeadingName(dialog, 'plexisum prompt');
    assert.match(heading.textContent, /Rename sheet/);
    const cancel = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Cancel');
    cancel.click();
    await promise;
});

test('PlexiSum permission-matrix dialog names itself through a real heading', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const api = { trapFocus: () => () => {}, setStatus: () => {}, showConfirm: async () => true };
    installSharingPanels({ state: { workbookId: '42', grants: [], ranges: [] }, root, api });
    api.openPermissionMatrixPanel();
    const dialog = root.querySelector('.plexisum-permission-dialog');
    const heading = assertHeadingName(dialog, 'permission matrix');
    assert.match(heading.textContent, /Permissions/);
});

test('PlexiStash preview dialog exposes the item title as a real heading', () => {
    const viewer = openStashViewer({ id: 'x', title: 'Report.txt', item_type: 'note', metadata: {} });
    const dialog = document.querySelector('.plexistash-viewer[role="dialog"]');
    const heading = assertHeadingName(dialog, 'stash preview');
    assert.match(heading.textContent, /Report\.txt/);
    viewer.close();
});

test('PlexiStash share panel exposes its visible title as a real heading', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mountStashWorkspace(host, { id: '7', title: 'Report.txt', item_type: 'file' }, { onBack() {} });
    const shareBtn = Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Share');
    shareBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const dialog = document.querySelector('.plexistash-share-panel[role="dialog"]');
    const heading = assertHeadingName(dialog, 'stash share panel');
    assert.match(heading.textContent, /Share/);
});
