// Regression: ad-hoc / self-managed dialogs used to leave the page behind them
// interactive (no inert/aria-hidden on siblings). Assertions are scalar and
// attribute based only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
const doc = window.document;

const { inertDialogSiblings, DIALOG_INERT_MARKER } = await import(
    '../../src/js/ui/dialog-inert.js'
);

function resetDom() {
    while (doc.body.firstChild) doc.body.removeChild(doc.body.firstChild);
}

test('inertDialogSiblings marks siblings and restores its own markers idempotently', () => {
    resetDom();
    const page = doc.createElement('div');
    const opener = doc.createElement('button');
    const dialog = doc.createElement('div');
    doc.body.append(page, opener, dialog);

    const restore = inertDialogSiblings(dialog);
    for (const el of [page, opener]) {
        assert.equal(el.hasAttribute(DIALOG_INERT_MARKER), true);
        assert.equal(el.hasAttribute('inert'), true);
        assert.equal(el.getAttribute('aria-hidden'), 'true');
    }
    assert.equal(dialog.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(dialog.hasAttribute('inert'), false);

    restore();
    restore();
    for (const el of [page, opener]) {
        assert.equal(el.hasAttribute(DIALOG_INERT_MARKER), false);
        assert.equal(el.hasAttribute('inert'), false);
        assert.equal(el.hasAttribute('aria-hidden'), false);
    }
});

test('PlexiSum ui-dialog inerts background on open and releases it on close', async () => {
    resetDom();
    const behind = doc.createElement('button');
    behind.id = 'behind';
    doc.body.appendChild(behind);
    const { createDialog } = await import('../../src/js/suite/apps/plexisum/local-viewer/ui-dialog.js');
    const dialog = createDialog({ title: 'Inert check', doc });
    dialog.open();
    assert.equal(behind.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(behind.getAttribute('aria-hidden'), 'true');
    dialog.close();
    assert.equal(behind.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(behind.hasAttribute('inert'), false);
});

test('PlexiScribe overlay restores its opener after inerting the page', async () => {
    resetDom();
    const opener = doc.createElement('button');
    opener.id = 'scribe-opener';
    doc.body.appendChild(opener);
    opener.focus();
    const editor = doc.createElement('div');
    editor.className = 'plexiscribe-editor';
    doc.body.appendChild(editor);
    const { showFindReplace } = await import('../../src/js/plexiscribe/dialogs.js');
    showFindReplace(editor);
    const overlay = doc.getElementById('plexiscribe-dialog-overlay');
    assert.equal(opener.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(editor.hasAttribute(DIALOG_INERT_MARKER), true);
    doc.getElementById('plexiscribe-dialog-close').click();
    assert.equal(opener.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(opener.hasAttribute('inert'), false);
    assert.equal(overlay.classList.contains('hidden'), true);
});

test('every self-managed dialog module routes through the shared inert helper', () => {
    const files = [
        'src/js/suite/apps/plexistash/dialogs.js',
        'src/js/suite/apps/plexistash/viewer.js',
        'src/js/suite/apps/plexistash/workspace.js',
        'src/js/suite/apps/plexisum/local-viewer/ui-dialog.js',
        'src/js/suite/apps/plexisum/workspace/panels.js',
        'src/js/suite/apps/plexisum/workspace/panels-sharing.js',
        'src/js/plexiscribe/dialogs.js',
        'src/js/artifact-editor.js',
        'src/js/modules/messages/message-actions.js',
        // voice/ui.js no longer self-manages its dialog: the recording-consent
        // prompt opens through ui/modal.js, which inerts the background.
        'src/js/suite/launcher/drag-drop.js',
        'src/js/suite/apps/plexisum/local-viewer/export-dialog.js',
    ];
    for (const rel of files) {
        const source = fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
        assert.match(source, /inertDialogSiblings\(/, rel + ' must inert its background');
    }
});
