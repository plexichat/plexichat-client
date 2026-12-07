// UX-146 regression: PlexiSum's shared in-app dialog (showPrompt/showConfirm/
// showCellPicker) inerted the surrounding page before the caller moved focus
// into the dialog. The focused opener is a sibling of the backdrop, so it was
// hidden while still focused. Focus now enters first and the shared setter is
// activated afterwards; restore is idempotent on every close path.
// Plain stub nodes only -- scalar/attribute assertions, no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const PANELS_URL = new URL('../../src/js/suite/apps/plexisum/workspace/panels.js', import.meta.url);
const SOURCE = fs.readFileSync(PANELS_URL, 'utf8');
const MARKER = 'data-pcx-selfdialog-inerted';

function makeStubDocument() {
    const events = [];
    const label = (node) => node.textContent || node.className || node.tagName;
    function element(tag) {
        const node = {
            tagName: String(tag).toUpperCase(),
            attrs: Object.create(null),
            className: '',
            textContent: '',
            value: '',
            type: '',
            id: '',
            parentElement: null,
            parentNode: null,
            children: [],
            listeners: Object.create(null),
            dataset: {},
            style: {},
            hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name); },
            getAttribute(name) { return this.hasAttribute(name) ? this.attrs[name] : null; },
            setAttribute(name, value) {
                this.attrs[name] = value == null ? '' : String(value);
                if (name === 'inert') events.push('inert:' + label(this));
            },
            removeAttribute(name) { delete this.attrs[name]; },
            appendChild(child) { child.parentElement = this; child.parentNode = this; this.children.push(child); return child; },
            append(...nodes) { for (const child of nodes) this.appendChild(child); },
            replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
            removeChild(child) {
                const at = this.children.indexOf(child);
                if (at !== -1) this.children.splice(at, 1);
                child.parentElement = null; child.parentNode = null;
                return child;
            },
            remove() { if (this.parentElement) this.parentElement.removeChild(this); },
            contains(other) { return other === this || this.children.some((child) => child.contains(other)); },
            addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
            removeEventListener(type, fn) {
                const bucket = this.listeners[type] || [];
                const at = bucket.indexOf(fn);
                if (at !== -1) bucket.splice(at, 1);
            },
            dispatch(type, event = {}) { for (const fn of [...(this.listeners[type] || [])]) fn(event); },
            click() { this.dispatch('click', { target: this }); },
            focus() { doc.activeElement = this; events.push('focus:' + label(this)); },
            select() {},
            querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
            querySelectorAll() { return []; },
        };
        return node;
    }
    const body = element('body');
    const doc = {
        body,
        activeElement: null,
        createElement: element,
        contains(node) { return body.contains(node); },
    };
    return { doc, body, events };
}

function findButton(root, text) {
    for (const child of root.children) {
        if (child.tagName === 'BUTTON' && child.textContent === text) return child;
        const found = findButton(child, text);
        if (found) return found;
    }
    return null;
}

test('shared dialog moves focus inside before inerting the opener and restores idempotently', async () => {
    const { doc, body, events } = makeStubDocument();
    globalThis.document = doc;
    const opener = doc.createElement('button');
    opener.className = 'toolbar-opener';
    body.appendChild(opener);
    doc.activeElement = opener;
    opener.focus();

    const { showConfirm } = await import('../../src/js/suite/apps/plexisum/workspace/panels.js');
    const settled = showConfirm({ root: body }, { title: 'Confirm', message: 'Sure?' });
    const backdrop = body.children.find((child) => child.className === 'plexisum-dialog-backdrop');
    assert.ok(backdrop, 'backdrop is attached to the workspace root');
    const cancel = findButton(backdrop, 'Cancel');
    assert.ok(cancel, 'cancel action exists');

    assert.equal(events.indexOf('focus:Cancel') !== -1, true, 'focus entered the dialog');
    assert.ok(
        events.indexOf('focus:Cancel') < events.indexOf('inert:toolbar-opener'),
        'focus lands inside the dialog before its siblings become inert',
    );

    assert.equal(opener.getAttribute(MARKER), '');
    assert.equal(opener.getAttribute('inert'), '');
    assert.equal(opener.getAttribute('aria-hidden'), 'true');
    assert.equal(backdrop.hasAttribute('inert'), false, 'the dialog backdrop itself stays interactive');

    cancel.click();
    assert.equal(await settled, false, 'cancel resolves false');
    assert.equal(opener.hasAttribute(MARKER), false);
    assert.equal(opener.hasAttribute('inert'), false);
    assert.equal(opener.hasAttribute('aria-hidden'), false);
    assert.equal(body.children.includes(backdrop), false, 'backdrop removed on close');

    // Every dismissal path funnels through the guarded closeDialog; a second
    // close must not re-apply or double-restore inert state.
    backdrop.dispatch('mousedown', { target: backdrop });
    cancel.click();
    assert.equal(await settled, false);
    assert.equal(opener.hasAttribute(MARKER), false);
    assert.equal(opener.hasAttribute('inert'), false);
});

test('panels.js activates inert after focus and restores it on the guarded close path', () => {
    assert.equal(
        SOURCE.includes("import { inertDialogSiblings } from '../../../../ui/dialog-inert.js';"),
        true,
        'shared setter still imported',
    );
    assert.equal(SOURCE.includes('const activateInert = () => {'), true, 'deferred activation hook exists');
    assert.equal(SOURCE.includes('if (inertActivated) return;'), true, 'activation is idempotent');
    assert.equal(SOURCE.includes('restoreInert = inertDialogSiblings(backdrop);'), true, 'setter wired');
    assert.equal(SOURCE.includes('const restoreInert = inertDialogSiblings(backdrop);'), false,
        'no eager inert before focus');
    assert.ok(SOURCE.indexOf('if (closed) return;') < SOURCE.indexOf('restoreInert();'),
        'close path is guarded before restore');

    const confirmStart = SOURCE.indexOf('export function showConfirm(');
    assert.ok(confirmStart !== -1, 'showConfirm exists');
    const confirmBlock = SOURCE.slice(confirmStart, SOURCE.indexOf('export function showCellPicker(', confirmStart));
    assert.ok(
        confirmBlock.indexOf('cancel.focus();') < confirmBlock.indexOf('view.activateInert();'),
        'focus moves into the dialog before its background is hidden',
    );
    assert.equal(
        SOURCE.includes('return { backdrop, dialog, body, actions, closeDialog, activateInert,'),
        true,
        'activation hook exposed to every caller',
    );
});
