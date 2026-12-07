import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { EXPORT_FORMATS, EXPORT_SCOPES, renderExportDialog } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/export-dialog.js'
);

function mount(options = {}) {
    const calls = { export: [], cancel: 0, done: 0 };
    const overlay = renderExportDialog({
        sheets: [{ id: 1, name: 'Sales' }, { id: 2, name: 'Costs' }],
        activeSheetName: 'Sales',
        title: 'Q3 report',
        onExport: (value) => calls.export.push(value),
        onCancel: () => { calls.cancel += 1; },
        onDone: () => { calls.done += 1; },
        ...options,
    });
    window.document.body.appendChild(overlay);
    return { overlay, panel: overlay.querySelector('[role="dialog"]'), calls };
}

test('format and scope catalogues cover native, binary and plain-text exports', () => {
    assert.deepEqual(EXPORT_FORMATS.map((f) => f.value), ['csv', 'xlsx', 'plexisum']);
    assert.deepEqual(EXPORT_SCOPES.map((s) => s.value), ['sheet', 'workbook']);
});

test('dialog exposes labelled format/scope groups and derives the default filename', async () => {
    const { panel } = mount();
    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.equal(panel.querySelectorAll('input[name="plexisum-export-format"]').length, 3);
    assert.equal(panel.querySelectorAll('input[name="plexisum-export-scope"]').length, 2);
    const filename = panel.querySelector('input[aria-label="Export file name"]');
    assert.equal(filename.value, 'Q3 report.csv');
    assert.match(panel.querySelector('.plexisum-export-summary').textContent, /Active sheet|Sales/);
    await Promise.resolve();
    assert.ok(window.document.activeElement === panel.querySelector('[data-autofocus]'));
});

test('choosing a format updates the filename and the scope summary', () => {
    const { panel } = mount();
    const native = panel.querySelector('input[name="plexisum-export-format"][value="plexisum"]');
    native.checked = true;
    native.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(panel.querySelector('input[aria-label="Export file name"]').value, 'Q3 report.plexisum');
    assert.equal(panel.querySelector('input[name="plexisum-export-scope"][value="workbook"]').disabled, true);

    const workbook = panel.querySelector('input[name="plexisum-export-scope"][value="workbook"]');
    workbook.disabled = false;
    const xlsx = panel.querySelector('input[name="plexisum-export-format"][value="xlsx"]');
    xlsx.checked = true;
    xlsx.dispatchEvent(new window.Event('change', { bubbles: true }));
    workbook.checked = true;
    workbook.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.match(panel.querySelector('.plexisum-export-summary').textContent, /2 sheets/);
});

test('confirm passes the selected options and removes the dialog', () => {
    const { overlay, panel, calls } = mount();
    panel.querySelector('input[name="plexisum-export-scope"][value="workbook"]').click();
    panel.querySelector('input[aria-label="Export file name"]').value = 'extract.csv';
    const buttons = Array.from(panel.querySelectorAll('button'));
    buttons.find((b) => b.textContent === 'Export').click();
    assert.deepEqual(calls.export, [{ format: 'csv', scope: 'workbook', filename: 'extract.csv' }]);
    assert.equal(calls.done, 1);
    assert.equal(window.document.body.contains(overlay), false);
});

test('Cancel and Escape abort without exporting', () => {
    const first = mount();
    Array.from(first.panel.querySelectorAll('button')).find((b) => b.textContent === 'Cancel').click();
    assert.deepEqual(first.calls.export, []);
    assert.equal(first.calls.cancel, 1);

    const second = mount();
    second.panel.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.deepEqual(second.calls.export, []);
    assert.equal(second.calls.cancel, 1);
    assert.equal(window.document.body.contains(second.overlay), false);
});
