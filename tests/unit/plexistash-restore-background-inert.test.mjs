// The PlexiStash restore confirmation traps Tab with attachFocusTrap, so the
// page behind it must be inerted through the shared background-inert setter.
// Plain stub nodes keep this focused test scalar/attribute only: no happy-dom
// Window and therefore no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inertDialogSiblings, DIALOG_INERT_MARKER } from '../../src/js/ui/dialog-inert.js';

function stub(tag) {
    return {
        tag,
        attrs: Object.create(null),
        parentElement: null,
        children: [],
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name); },
        getAttribute(name) { return this.hasAttribute(name) ? this.attrs[name] : null; },
        setAttribute(name, value) { this.attrs[name] = value == null ? '' : String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
    };
}

test('shared background-inert setter marks siblings, never the dialog', () => {
    const parent = stub('body');
    const history = stub('div');       // holds the focused Restore opener
    const other = stub('button');
    const overlay = stub('div');       // the focus-trapped alertdialog overlay
    parent.children = [history, other, overlay];
    for (const child of parent.children) child.parentElement = parent;

    const restore = inertDialogSiblings(overlay);
    for (const el of [history, other]) {
        assert.equal(el.getAttribute(DIALOG_INERT_MARKER), '');
        assert.equal(el.getAttribute('inert'), '');
        assert.equal(el.getAttribute('aria-hidden'), 'true');
    }
    assert.equal(overlay.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(overlay.hasAttribute('inert'), false);

    restore();
    restore();
    for (const el of [history, other]) {
        assert.equal(el.hasAttribute(DIALOG_INERT_MARKER), false);
        assert.equal(el.hasAttribute('inert'), false);
        assert.equal(el.hasAttribute('aria-hidden'), false);
    }
});

test('restore dialog routes through the setter and focuses before hiding', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/versions.js', import.meta.url), 'utf8',
    );
    assert.equal(
        source.includes("import { inertDialogSiblings } from '../../../ui/dialog-inert.js';"),
        true,
        'shared background-inert setter imported',
    );
    assert.equal(source.includes('inertDialogSiblings(overlay)'), true, 'setter applied to the overlay');
    assert.equal(source.includes('restoreInert();\n        overlay.remove();'), true, 'inert restored on close');
    assert.ok(
        source.indexOf('focusFirst(dialog)') < source.indexOf('inertDialogSiblings(overlay)'),
        'focus moves into the dialog before its background is aria-hidden',
    );
});
