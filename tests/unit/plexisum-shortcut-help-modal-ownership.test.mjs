// Regression: the PlexiSum "Keyboard shortcuts" overlay
// (src/js/suite/apps/plexisum/local-viewer/shortcuts.js) declares itself a
// modal dialog (role=dialog, aria-modal=true) and moves focus onto its Close
// button, but the document-level shortcut registry kept dispatching while it
// was open: pressing Ctrl+H / Ctrl+S / Ctrl+Shift+E behind the overlay opened
// search-replace, downloaded the workbook or opened the export dialog under a
// dialog the user was reading. The page behind it was also left fully
// interactive (no inert), so Tab could walk out of the declared modal.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installShortcuts } = await import('../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js');

// The registry installs one document-level capture listener per setup; drop
// the previous one so tests cannot observe each other's dispatches.
let disposePrevious = null;

function setup() {
    disposePrevious?.();
    const doc = window.document;
    doc.body.innerHTML = '';
    const trigger = doc.createElement('button');
    trigger.textContent = 'Help';
    doc.body.appendChild(trigger);
    trigger.focus();
    const toolbar = doc.createElement('div');
    doc.body.appendChild(toolbar);
    const calls = [];
    const api = {
        openSearchReplace: () => calls.push('search'),
        downloadFile: () => calls.push('download'),
        openExportDialog: () => calls.push('export'),
    };
    const { openShortcutHelp } = installShortcuts({ api, toolbar });
    disposePrevious = () => api.disposeShortcuts();
    return { doc, trigger, calls, openShortcutHelp };
}

function key(init, target) {
    const event = new window.KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
    });
    (target || window.document).dispatchEvent(event);
    return event;
}

test('ribbon chords are inert while the shortcut help dialog is open', () => {
    const { doc, trigger, calls, openShortcutHelp } = setup();
    const overlay = openShortcutHelp();
    const close = overlay.querySelector('.pssh-close');

    const search = key({ key: 'h', ctrlKey: true }, close);
    const download = key({ key: 's', ctrlKey: true }, close);
    key({ key: 'E', ctrlKey: true, shiftKey: true }, close);

    assert.deepEqual(calls, [], 'no ribbon action runs behind the open help dialog');
    assert.equal(search.defaultPrevented, true, 'a matching chord is consumed, not passed to the browser');
    assert.equal(download.defaultPrevented, true, 'the download chord is consumed too');
    assert.equal(doc.body.contains(overlay), true, 'the help dialog stays open');
    assert.equal(key({ key: 'a' }, close).defaultPrevented, false, 'unbound keys are left alone');

    close.click();
    key({ key: 'h', ctrlKey: true }, trigger);
    assert.deepEqual(calls, ['search'], 'the registry dispatches again once the dialog is dismissed');
});

test('the page behind the open help dialog is inert and released on dismissal', () => {
    const { trigger, openShortcutHelp } = setup();
    const overlay = openShortcutHelp();

    assert.equal(trigger.hasAttribute('inert'), true, 'the opener is inert while the dialog is open');
    assert.equal(trigger.getAttribute('aria-hidden'), 'true', 'and hidden from assistive tech');

    overlay.querySelector('.pssh-close').click();

    assert.equal(trigger.hasAttribute('inert'), false, 'inert is released on dismissal');
    assert.equal(trigger.getAttribute('aria-hidden'), null, 'aria-hidden is released on dismissal');
    assert.equal(window.document.activeElement === trigger, true, 'focus still returns to the opener');
});
