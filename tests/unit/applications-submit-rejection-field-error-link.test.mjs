/**
 * UX-107 regression (WCAG 3.3.1 / 4.1.3): the Settings -> Applications
 * create/update submit path wrote a failed async result (and a thrown
 * network error) only into the visible #app-form-error alert, leaving the
 * offending #app-name input unflagged, unlinked and unfocused. The sibling
 * client-side empty-name path already uses the shared flagFieldError helper.
 * This asserts the async rejection paths now mirror that accepted contract.
 * Scalar/attribute assertions only — happy-dom DOM objects are never deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example/settings.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.showToast = () => {};
win.renderSpinner = () => '<span class="spinner"></span>';
win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.copyToClipboard = () => {};

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;
const { setupApplicationHandlers } = await import('../../src/js/settings/applications/index.js');

function mount() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;
    document.body.innerHTML = `
        <form id="app-form">
            <label for="app-name">Application Name</label>
            <input type="text" id="app-name" aria-describedby="app-name-hint">
            <p id="app-name-hint">The name of your application.</p>
            <textarea id="app-description"></textarea>
            <input type="text" id="app-icon-emoji">
            <input type="checkbox" id="cap-public-bot">
            <input type="checkbox" id="cap-message-read">
            <input type="checkbox" id="cap-slash-commands">
            <input type="checkbox" id="cap-interaction-components">
            <div id="app-form-error" class="error-message" role="alert" aria-live="assertive"></div>
            <button type="submit" id="save-app-btn">Save</button>
        </form>`;
    document.getElementById('app-name').value = 'My Bot';
    setupApplicationHandlers();
    return {
        form: document.getElementById('app-form'),
        input: document.getElementById('app-name'),
        error: document.getElementById('app-form-error'),
    };
}

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });
function describedBy(input) {
    return (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
}

test('async create rejection flags, links, announces and focuses the name field', async () => {
    const { form, input, error } = mount();
    const original = PlexiAPI.createApplication;
    PlexiAPI.createApplication = async () => ({ error: { message: 'Name already taken', code: 409 } });
    try {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
        await tick(); await tick();
        assert.match(error.textContent, /Name already taken/, 'the visible inline reason stays');
        assert.equal(error.getAttribute('role'), 'alert', 'error announces itself');
        assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive, not polite');
        assert.equal(input.getAttribute('aria-invalid'), 'true', 'offending control flagged invalid');
        const ids = describedBy(input);
        assert.equal(ids.includes('app-form-error'), true, 'error linked via aria-describedby');
        assert.equal(ids.includes('app-name-hint'), true, 'pre-existing hint link preserved');
        assert.equal(document.activeElement === input, true, 'focus moves to the invalid control');

        input.value = 'Another Name';
        input.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.equal(error.textContent, '', 'message cleared on correction');
        assert.equal(input.hasAttribute('aria-invalid'), false, 'aria-invalid removed');
        const after = describedBy(input);
        assert.equal(after.includes('app-form-error'), false, 'stale error link removed');
        assert.equal(after.includes('app-name-hint'), true, 'hint link retained');
    } finally {
        PlexiAPI.createApplication = original;
    }
});

test('thrown network error also flags the offending name field', async () => {
    const { form, input, error } = mount();
    const original = PlexiAPI.createApplication;
    PlexiAPI.createApplication = async () => { throw new Error('Network down'); };
    try {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
        await tick(); await tick();
        assert.match(error.textContent, /Failed to save application/, 'visible fallback copy stays');
        assert.equal(input.getAttribute('aria-invalid'), 'true', 'offending control flagged invalid');
        assert.equal(describedBy(input).includes('app-form-error'), true, 'error linked');
        assert.equal(document.activeElement === input, true, 'focus moves to the invalid control');
    } finally {
        PlexiAPI.createApplication = original;
    }
});

test('the shared helper is used on the async rejection and caught-throw branches', () => {
    const src = readFileSync(
        new URL('../../src/js/settings/applications/index.js', import.meta.url), 'utf8',
    );
    assert.match(src, /from '\.\.\/\.\.\/app\/form-field-errors\.js'/,
        'imports the shared helper');
    const flagged = (src.match(/flagFieldError\('app-name', 'app-form-error'/g) || []).length;
    assert.equal(flagged >= 3, true,
        'empty-name, async result.error and caught-throw paths all flag #app-name');
});
