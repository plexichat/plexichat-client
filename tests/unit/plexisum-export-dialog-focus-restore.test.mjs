import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderExportDialog } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/export-dialog.js'
);

async function mountWithFocusedOpener() {
    const opener = window.document.createElement('button');
    opener.textContent = 'Export';
    window.document.body.appendChild(opener);
    opener.focus();
    assert.equal(window.document.activeElement === opener, true);

    const overlay = renderExportDialog({ title: 'Q3 report' });
    window.document.body.appendChild(overlay);
    // Let the deferred autofocus settle so it cannot steal focus after close.
    await Promise.resolve();
    assert.equal(window.document.activeElement !== opener, true);
    return { opener, overlay };
}

function cancelButton(overlay) {
    return Array.from(overlay.querySelectorAll('button')).find((b) => b.textContent === 'Cancel');
}

test('Cancel returns keyboard focus to the invoking control', async () => {
    const { opener, overlay } = await mountWithFocusedOpener();
    cancelButton(overlay).click();
    assert.equal(window.document.activeElement === opener, true);
});

test('Escape dismissal returns keyboard focus to the invoking control', async () => {
    const { opener, overlay } = await mountWithFocusedOpener();
    overlay.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(window.document.activeElement === opener, true);
});
