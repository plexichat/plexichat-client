// Regression: the PlexiSum "Keyboard shortcuts" help overlay
// (src/js/suite/apps/plexisum/local-viewer/shortcuts.js) moves focus onto its
// Close button when opened. Both dismissal paths (Escape and the Close button)
// removed the overlay node without handing focus back, dropping keyboard focus
// to <body>. Scalar/identity assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installShortcuts } = await import('../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js');

function setup() {
    const doc = window.document;
    doc.body.innerHTML = '';
    const trigger = doc.createElement('button');
    trigger.textContent = 'Help';
    doc.body.appendChild(trigger);
    trigger.focus();
    const toolbar = doc.createElement('div');
    doc.body.appendChild(toolbar);
    const api = {};
    installShortcuts({ api, toolbar });
    return { doc, trigger, api };
}

test('Escape restores focus to the control that opened the shortcut help overlay', () => {
    const { doc, trigger, api } = setup();
    const overlay = api.openShortcutHelp();
    const close = overlay.querySelector('.pssh-close');
    assert.equal(doc.activeElement === close, true, 'focus enters the Close button');
    overlay.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(doc.body.contains(overlay), false, 'Escape removes the overlay');
    assert.equal(doc.activeElement === trigger, true, 'focus returns to the opener');
    api.disposeShortcuts();
});

test('Close button restores focus to the opener', () => {
    const { doc, trigger, api } = setup();
    const overlay = api.openShortcutHelp();
    const close = overlay.querySelector('.pssh-close');
    assert.equal(doc.activeElement === close, true, 'focus enters the Close button');
    close.click();
    assert.equal(doc.body.contains(overlay), false, 'Close removes the overlay');
    assert.equal(doc.activeElement === trigger, true, 'focus returns to the opener');
    api.disposeShortcuts();
});

test('a detached opener is skipped on dismissal', () => {
    const { doc, trigger, api } = setup();
    const overlay = api.openShortcutHelp();
    trigger.remove();
    const close = overlay.querySelector('.pssh-close');
    close.click();
    assert.equal(doc.body.contains(overlay), false, 'overlay removed');
    assert.equal(doc.activeElement === doc.body, true, 'detached opener is skipped');
    api.disposeShortcuts();
});
