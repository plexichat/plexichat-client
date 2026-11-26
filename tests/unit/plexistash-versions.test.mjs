import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    buildVersionComparison,
    renderVersionCompare,
    createRestoreDialog,
    createVersionHistory,
} = await import('../../src/js/suite/apps/plexistash/versions.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function key(el, value) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
}

test('buildVersionComparison flags changed fields only', () => {
    const rows = buildVersionComparison(
        { id: 1, content_type: 'text/plain', size_bytes: 100 },
        { id: 2, content_type: 'text/plain', size_bytes: 250 },
    );
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
    assert.equal(byKey.id.changed, true);
    assert.equal(byKey.size_bytes.changed, true);
    assert.equal(byKey.content_type.changed, false);
    assert.equal(byKey.size_bytes.before, '100 B');
    assert.match(byKey.size_bytes.after, /KB|B/);
});

test('renderVersionCompare renders a labelled two-column table', () => {
    const node = renderVersionCompare({
        before: { id: 1, content_type: 'image/png' },
        after: { id: 2, content_type: 'image/webp' },
    });
    assert.equal(node.getAttribute('role'), 'region');
    const headers = Array.from(node.querySelectorAll('thead th')).map((th) => th.textContent);
    assert.deepEqual(headers, ['Field', 'Older version', 'Newer version']);
    assert.ok(node.querySelector('tbody tr.is-changed'), 'changed row highlighted');
});

test('createRestoreDialog confirms explicitly and is cancellable', () => {
    let confirmed = 0;
    let cancelled = 0;
    const handle = createRestoreDialog({
        version: { id: 4, created_at: Date.UTC(2026, 0, 2) },
        itemName: 'Notes.txt',
        onConfirm: () => { confirmed += 1; },
        onCancel: () => { cancelled += 1; },
    });
    document.body.appendChild(handle.element);
    const dialog = handle.element.querySelector('[role="alertdialog"]');
    assert.equal(dialog.getAttribute('aria-modal'), 'true');
    assert.match(dialog.textContent, /notes\.txt/i);
    assert.match(dialog.textContent, /restore/i);
    assert.match(dialog.textContent, /undo|history/i);

    click(dialog.querySelector('.plexistash-restore-confirm'));
    assert.equal(confirmed, 1);
    assert.equal(handle.element.isConnected, false, 'dialog closes on confirm');

    const second = createRestoreDialog({ onCancel: () => { cancelled += 1; } });
    document.body.appendChild(second.element);
    key(second.element.querySelector('[role="alertdialog"]'), 'Escape');
    assert.equal(cancelled, 1);
    second.close();
});

test('createRestoreDialog exposes its visible title as a heading (WCAG 1.3.1/2.4.6)', () => {
    const handle = createRestoreDialog({
        version: { created_at: 1000 },
        itemName: 'Notes.txt',
    });
    document.body.appendChild(handle.element);
    const dialog = handle.element.querySelector('[role="alertdialog"]');
    assert.ok(dialog, 'restore dialog is an alertdialog');

    const title = dialog.querySelector('strong');
    assert.ok(title, 'visible dialog title element exists');
    assert.match(title.textContent, /restore this version/i, 'title text preserved');

    const tag = title.tagName.toLowerCase();
    const role = title.getAttribute('role');
    const nativeHeading = /^h[2-6]$/.test(tag);
    const explicitHeading = role === 'heading';
    assert.equal(
        nativeHeading || explicitHeading,
        true,
        `dialog title is a heading (tag=${tag}, role=${role})`,
    );

    let level = Number(title.getAttribute('aria-level'));
    if (!level && nativeHeading) level = Number(tag[1]);
    assert.ok(
        level >= 2 && level <= 6,
        `dialog title has an appropriate aria-level (got ${title.getAttribute('aria-level')})`,
    );
    handle.close();
});

test('createVersionHistory restores only after confirmation and compares two picks', () => {
    const restored = [];
    const compared = [];
    const versions = [
        { id: 1, content_type: 'text/plain', size_bytes: 100, created_at: 1000 },
        { id: 2, content_type: 'text/plain', size_bytes: 200, created_at: 2000 },
        { id: 3, content_type: 'text/plain', size_bytes: 300, created_at: 3000 },
    ];
    const node = createVersionHistory({
        versions,
        currentVersionId: 3,
        onRestore: (v) => restored.push(v.id),
        onCompare: (a, b) => compared.push([a.id, b.id]),
    });
    document.body.appendChild(node);

    const entries = node.querySelectorAll('.plexistash-version-entry');
    assert.equal(entries.length, 3);
    assert.equal(entries[0].dataset.versionId, '3', 'newest first');
    assert.equal(entries[0].querySelector('.plexistash-version-restore').disabled, true, 'current cannot be restored');

    click(entries[1].querySelector('.plexistash-version-restore'));
    const dialog = document.body.querySelector('.plexistash-restore-dialog');
    assert.ok(dialog, 'restore asks for confirmation');
    assert.deepEqual(restored, [], 'no restore before confirm');
    click(dialog.querySelector('.plexistash-restore-confirm'));
    assert.deepEqual(restored, [2]);

    const boxes = node.querySelectorAll('.plexistash-version-select');
    boxes[1].checked = true;
    boxes[2].checked = true;
    click(node.querySelector('.plexistash-version-compare-btn'));
    assert.equal(compared.length, 1);
    assert.deepEqual(compared[0].sort(), [1, 2]);
    node.remove();
});
