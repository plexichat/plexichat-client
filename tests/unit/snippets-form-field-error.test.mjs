// Saved snippets form validation accessibility.
//
// A failed client-side submit used to be reported only through a transient
// toast: the offending input kept no aria-invalid, had no aria-describedby
// link to a persistent message, and a corrected value never cleared a visible
// error because there was none. The form now routes failures through the
// shared field-error helper (flag / link / announce / focus / clear).
// Scalar assertions only -- no DOM deep-diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;

const MODULE_URL = '../../src/js/features/snippets.js';
let instance = 0;

async function freshModule() {
    instance += 1;
    return import(`${MODULE_URL}?field-error=${instance}`);
}

async function openManager(mod) {
    globalThis.PlexiAPI = {
        listSnippets: async () => ({ snippets: [] }),
        createSnippet: async () => ({ success: true }),
        updateSnippet: async () => ({ success: true }),
    };
    document.body.innerHTML = '';
    await mod.showSnippetsModal();
    return document.getElementById('snippets-modal');
}

function submit(modal) {
    modal.querySelector('#snippets-form').dispatchEvent(
        new window.Event('submit', { bubbles: true, cancelable: true }),
    );
}

function describedBy(control) {
    return (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
}

test('an empty snippet name flags, links, announces and focuses the input', async () => {
    const mod = await freshModule();
    const modal = await openManager(mod);
    const name = modal.querySelector('#snippet-name-input');
    const error = modal.querySelector('#snippet-name-error');

    submit(modal);

    assert.equal(name.getAttribute('aria-invalid'), 'true', 'the name input is flagged invalid');
    assert.ok(describedBy(name).includes('snippet-name-error'),
        'aria-describedby must resolve to the visible inline error');
    assert.ok(error, 'an inline error node must exist');
    assert.match(error.textContent, /name/i, 'the reason is visible next to the field');
    assert.equal(error.getAttribute('role'), 'alert', 'the reason is announced');
    assert.equal(document.activeElement === name, true, 'focus moves to the first invalid field');

    name.value = 'Greeting';
    name.dispatchEvent(new window.Event('input', { bubbles: true }));

    assert.equal(name.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
    assert.equal(error.textContent, '', 'correction clears the visible reason');
    assert.ok(!describedBy(name).includes('snippet-name-error'),
        'correction removes the aria-describedby link');
});

test('empty content is flagged on the textarea after the name is valid', async () => {
    const mod = await freshModule();
    const modal = await openManager(mod);
    const name = modal.querySelector('#snippet-name-input');
    const content = modal.querySelector('#snippet-content-input');

    name.value = 'Greeting';
    submit(modal);

    assert.equal(content.getAttribute('aria-invalid'), 'true', 'the content field is flagged invalid');
    assert.ok(describedBy(content).includes('snippet-content-error'),
        'the content error is linked to the textarea');
    assert.equal(document.activeElement === content, true, 'focus moves to the invalid textarea');
    assert.equal(name.hasAttribute('aria-invalid'), false, 'the valid name is not flagged');
});

test('a successful save clears any inline error state', async () => {
    const mod = await freshModule();
    const modal = await openManager(mod);
    const name = modal.querySelector('#snippet-name-input');
    const content = modal.querySelector('#snippet-content-input');

    submit(modal);
    assert.equal(name.getAttribute('aria-invalid'), 'true', 'precondition: name flagged');

    name.value = 'Greeting';
    content.value = 'Hello there';
    submit(modal);
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    assert.equal(name.hasAttribute('aria-invalid'), false, 'successful save clears the name flag');
    assert.equal(content.hasAttribute('aria-invalid'), false, 'successful save leaves content clean');
    assert.equal(modal.querySelector('#snippet-name-error').textContent, '', 'name error is emptied');
});
