// UX-L24 regression: ui/dialog.js treated a control hidden with inline
// `display: none` as a real focus target. focus() on such a node is a no-op in
// browsers, so closing a dialog whose opener was hidden this way dropped
// keyboard focus to <body>, and the Tab trap could wrap onto an invisible
// control. Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createDialog, closeActiveDialog } = await import(
    '../../src/js/ui/dialog.js'
);

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}
function keydown(key, options = {}) {
    return new window.KeyboardEvent('keydown', { key, bubbles: true, ...options });
}
function button(label) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    return el;
}
afterEach(() => {
    while (closeActiveDialog(undefined)) { /* drain the stack */ }
});

test('a display:none opener is not refocused when the dialog closes', () => {
    resetDom();
    const opener = button('Open');
    document.body.appendChild(opener);
    opener.focus();
    let calls = 0;
    const realFocus = opener.focus.bind(opener);
    opener.focus = () => { calls += 1; realFocus(); };

    const dialog = createDialog({ title: 'Hidden opener' }).open();
    opener.style.display = 'none';
    dialog.close();

    assert.equal(calls, 0, 'no focus() call on an invisible opener');
    assert.equal(document.activeElement === opener, false,
        'focus did not land on a control the user cannot see');
});

test('initial focus skips a display:none control in the dialog body', () => {
    resetDom();
    const hidden = button('Hidden');
    hidden.style.display = 'none';
    const visible = button('Visible');
    const dialog = createDialog({ title: 'Hidden first', showCloseButton: false });
    dialog.body.append(hidden, visible);

    dialog.open();

    assert.equal(document.activeElement === hidden, false, 'invisible control is not focused');
    assert.equal(document.activeElement === visible, true, 'first visible control receives focus');
    dialog.close();
});

test('a control inside a display:none panel is skipped too', () => {
    resetDom();
    const panel = document.createElement('div');
    panel.style.display = 'none';
    const nested = button('Nested hidden');
    panel.appendChild(nested);
    const visible = button('Visible');
    const dialog = createDialog({ title: 'Hidden panel', showCloseButton: false });
    dialog.body.append(panel, visible);

    dialog.open();

    assert.equal(document.activeElement === nested, false,
        'control inside an inline-hidden panel is not a focus target');
    assert.equal(document.activeElement === visible, true, 'focus lands on the visible control');
    dialog.close();
});

test('Tab wrap skips display:none buttons at the trap boundary', () => {
    resetDom();
    const hiddenFirst = button('Hidden first');
    hiddenFirst.style.display = 'none';
    const first = button('First');
    const last = button('Last');
    const dialog = createDialog({ title: 'Trap', showCloseButton: false });
    dialog.footer.append(hiddenFirst, first, last);
    dialog.open();

    last.focus();
    document.dispatchEvent(keydown('Tab'));

    assert.equal(document.activeElement === first, true,
        'Tab wraps to the first visible control, not the hidden one');
    assert.equal(document.activeElement === hiddenFirst, false);

    first.focus();
    document.dispatchEvent(keydown('Tab', { shiftKey: true }));
    assert.equal(document.activeElement === last, true, 'Shift+Tab still wraps to the last');
    dialog.close();
});
