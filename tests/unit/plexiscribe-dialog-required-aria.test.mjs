// WCAG 4.1.2 / 3.3.2 regression: PlexiScribe form-dialog fields declared
// `required: true` only set the native `required` property. Because the dialog
// form uses `noValidate`, native validation never fires and assistive tech was
// never told the control is required. Assert scalar attribute values only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const dialogs = await import('../../src/js/plexiscribe/prompt-dialogs.js');

function activeForm() {
    return document.querySelector('.pcx-dialog.plexiscribe-form-dialog form');
}
function resetDom() {
    document.querySelectorAll('.pcx-dialog').forEach((el) => el.remove());
}
function cancel(form) {
    form.querySelector('.plexiscribe-form-actions button').click();
}

test('required PlexiScribe dialog fields expose aria-required="true"', async () => {
    resetDom();
    const pending = dialogs.promptTable();
    const form = activeForm();
    assert.ok(form, 'the dialog form rendered');

    for (const name of ['cols', 'rows']) {
        const input = form.querySelector(`[name="${name}"]`);
        assert.equal(input.required, true, `${name}: native required is set`);
        assert.equal(input.getAttribute('aria-required'), 'true',
            `${name}: requiredness must be exposed to assistive tech`);
    }
    cancel(form);
    assert.equal(await pending, null);
});

test('optional dialog fields are not marked aria-required', async () => {
    resetDom();
    const pending = dialogs.promptLink();
    const form = activeForm();
    const displayText = form.querySelector('[name="text"]');

    assert.equal(displayText.required, false);
    assert.equal(displayText.getAttribute('aria-required'), null,
        'an optional field must not claim to be required');
    cancel(form);
    assert.equal(await pending, null);
});

test('required textarea dialog fields also expose aria-required="true"', async () => {
    resetDom();
    const pending = dialogs.promptPasteText();
    const form = activeForm();
    const text = form.querySelector('[name="text"]');

    assert.equal(text.tagName, 'TEXTAREA');
    assert.equal(text.required, true);
    assert.equal(text.getAttribute('aria-required'), 'true');
    cancel(form);
    assert.equal(await pending, null);
});

test('field-level help text stays linked via aria-describedby', async () => {
    resetDom();
    // The prompt dialog builder already wires field.help -> aria-describedby;
    // this asserts the new aria-required addition did not displace that link.
    const { openFormDialog } = dialogs;
    const pending = openFormDialog({
        title: 'Hint check',
        fields: [{ name: 'code', label: 'Code', required: true, help: 'Six digits.' }],
    });
    const form = activeForm();
    const input = form.querySelector('[name="code"]');
    const help = form.querySelector('.plexiscribe-form-help');
    assert.equal(input.getAttribute('aria-required'), 'true');
    assert.ok(help, 'helper text rendered');
    assert.ok((input.getAttribute('aria-describedby') || '').split(/\s+/).includes(help.id),
        'helper id is linked via aria-describedby');
    cancel(form);
    assert.equal(await pending, null);
});
