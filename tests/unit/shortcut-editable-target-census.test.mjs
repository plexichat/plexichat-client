/**
 * Shortcut/editable-target census.
 *
 * Every shortcut surface that can see a key event from a focused control must
 * defer to that control when it is a text-entry or contenteditable region.
 * The shared guard (app/shortcut-guard.js) reads the `contenteditable`
 * attribute directly so `contenteditable=""` and `contenteditable="plaintext-only"`
 * count too -- `isContentEditable` is not available on every target (plain
 * object stubs, some embedded views) and the empty value is spec-true.
 *
 * These assertions are scalar/boolean only: no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { createShortcutRegistry } from '../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js';
import { isTypingTarget } from '../../src/js/suite/apps/plexiboard/tools.js';
import { isSelectAllShortcut } from '../../src/js/suite/apps/plexistash/bulk-selection.js';
import { resolvePreviewShortcut } from '../../src/js/suite/apps/plexistash/preview-controls.js';
import { createUiMethods } from '../../src/js/voice/ui.js';

/** Minimal event target: only the surface the guards are allowed to read. */
function target({ tagName = 'DIV', editable = null, type = '' } = {}) {
    return {
        tagName,
        type,
        getAttribute(name) {
            return name === 'contenteditable' && editable !== null ? editable : null;
        },
    };
}

function key(init = {}, tgt = null) {
    return {
        key: init.key ?? 'x',
        ctrlKey: Boolean(init.ctrlKey),
        altKey: Boolean(init.altKey),
        shiftKey: Boolean(init.shiftKey),
        metaKey: Boolean(init.metaKey),
        target: tgt,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
    };
}

const EDITABLE_TARGETS = [
    target({ tagName: 'INPUT' }),
    target({ tagName: 'TEXTAREA' }),
    target({ editable: 'true' }),
    target({ editable: '' }),
    target({ editable: 'plaintext-only' }),
];

test('the shortcut registry leaves bare printable bindings to editable targets', () => {
    const registry = createShortcutRegistry();
    let calls = 0;
    // No allowInInput: a binding that is just a printable character must never
    // cancel the key while a text field or contenteditable region has focus.
    registry.register({ id: 'bare-help', combo: 'Shift+/', handler: () => { calls += 1; } });

    for (const tgt of EDITABLE_TARGETS) {
        const event = key({ key: '?', shiftKey: true }, tgt);
        assert.equal(registry.handleKey(event), null, `${tgt.tagName} ${tgt.getAttribute('contenteditable')} keeps the key`);
        assert.equal(event.defaultPrevented, false);
        assert.equal(calls, 0);
    }

    const grid = key({ key: '?', shiftKey: true }, target({ tagName: 'TD' }));
    assert.equal(registry.handleKey(grid)?.id, 'bare-help');
    assert.equal(calls, 1);
    assert.equal(grid.defaultPrevented, true);
});

test('allowInInput stays an explicit opt-in for non-typing bindings', () => {
    const registry = createShortcutRegistry();
    registry.register({ id: 'f1-help', combo: 'F1', handler: () => {}, allowInInput: true });
    const event = key({ key: 'F1' }, target({ tagName: 'INPUT' }));
    assert.equal(registry.handleKey(event)?.id, 'f1-help');
});

test('local isTypingTarget copies recognize every editable contenteditable value', () => {
    assert.equal(isTypingTarget(target({ tagName: 'INPUT' })), true);
    assert.equal(isTypingTarget(target({ editable: 'true' })), true);
    assert.equal(isTypingTarget(target({ editable: '' })), true);
    assert.equal(isTypingTarget(target({ editable: 'plaintext-only' })), true);
    assert.equal(isTypingTarget(target({ editable: 'false' })), false);
    assert.equal(isTypingTarget(target({ tagName: 'BUTTON' })), false);
    assert.equal(isTypingTarget(null), false);
});

test('voice push-to-talk defers to editable targets', () => {
    const voice = createUiMethods();
    assert.equal(voice._isTypingTarget({ target: target({ tagName: 'TEXTAREA' }) }), true);
    assert.equal(voice._isTypingTarget({ target: target({ editable: '' }) }), true);
    assert.equal(voice._isTypingTarget({ target: target({ editable: 'plaintext-only' }) }), true);
    assert.equal(voice._isTypingTarget({ target: target({ tagName: 'CANVAS' }) }), false);
});

test('select-all and preview shortcuts yield to editable targets', () => {
    assert.equal(isSelectAllShortcut({ key: 'a', ctrlKey: true, target: target({ tagName: 'INPUT' }) }), false);
    assert.equal(isSelectAllShortcut({ key: 'a', ctrlKey: true, target: target({ editable: '' }) }), false);
    assert.equal(isSelectAllShortcut({ key: 'a', ctrlKey: true }), true);

    assert.equal(resolvePreviewShortcut({ key: 'q', target: target({ tagName: 'INPUT' }) }), null);
    assert.equal(resolvePreviewShortcut({ key: 'q', target: target({ editable: 'plaintext-only' }) }), null);
    assert.equal(resolvePreviewShortcut({ key: 'q' }), 'rotate-left');
});

test('document-level undo and stash preview handlers defer to editable targets', () => {
    const workspace = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexisum/workspace.js', import.meta.url), 'utf8',
    );
    assert.match(workspace, /isEditableTarget\(event\.target\)/,
        'the PlexiSum capture-phase undo/redo handler must skip text fields');

    const viewer = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/viewer.js', import.meta.url), 'utf8',
    );
    assert.match(viewer, /isEditableTarget\(target\)/,
        'the PlexiStash preview single-key shortcuts must skip editable targets');
});
