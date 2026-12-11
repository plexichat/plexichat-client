/**
 * A11y regression (WCAG 3.3.1 / 4.1.2), the remaining sibling of the
 * disable-2FA server-rejection fix: enabling 2FA is gated by the edit
 * modal's password field (#edit-input, dataset.field='2fa-password').
 * handleEditSubmit closed that modal and fire-and-forgot doEnable2FA(), so a
 * server 401 ("Invalid password") surfaced only as a transient toast -- focus
 * returned to the opener, no field was flagged or linked, and the user had to
 * reopen the gate with no indication the password was the rejected field.
 * doEnable2FA now returns its outcome and the gate reopens on a 401 with the
 * message routed through the shared field-error contract. A 409 (already
 * enabled), a network failure or a 500 is not the password field's fault and
 * stays toast + live-region only, with the modal left closed.
 *
 * Scalar / attribute assertions only: no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings.html' });
// Node 24 exposes navigator as a getter-only global, so plain assignment throws.
for (const key of ['window', 'document', 'localStorage', 'sessionStorage',
    'navigator', 'location', 'HTMLElement', 'Event']) {
    Object.defineProperty(globalThis, key, {
        value: key === 'window' ? win : win[key],
        writable: true, configurable: true,
    });
}
globalThis.AppState = { currentUser: { id: 'user-a' } };
win.AppState = globalThis.AppState;
win.escapeCssSelector = (v) => String(v).replace(/["\\]/g, '\\$&');
win.renderSpinner = () => '<span class="spinner"></span>';
win.renderInlineLoading = (text) => `<span>${text}</span>`;
const toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;
const { setCurrentUser } = await import('../../src/js/settings/state.js');
setCurrentUser({ id: 'user-a', username: 'alice', email: 'alice@example.com' });

const { showEditModal, handleEditSubmit } = await import(
    '../../src/js/settings/profile/edit.js'
);

function mount() {
    globalThis.window = win;
    globalThis.document = win.document;
    win.document.body.innerHTML = `
        <div id="edit-modal" class="modal hidden">
            <div class="modal-content">
                <h2 id="edit-modal-title"></h2>
                <form id="edit-form">
                    <label id="edit-label" for="edit-input">Value</label>
                    <input type="text" id="edit-input" required aria-required="true">
                    <div class="form-group hidden" id="password-confirm-group">
                        <label for="current-password">Current Password</label>
                        <input type="password" id="current-password">
                    </div>
                    <div class="error-message" id="edit-error"></div>
                    <button type="submit">Save</button>
                </form>
            </div>
        </div>
        <div id="2fa-status"></div>
        <button id="setup-2fa-btn"></button>
        <div id="2fa-actions"></div>
        <div id="2fa-setup-container" class="hidden">
            <img id="2fa-qr-code" alt="2FA QR Code" />
            <code id="2fa-secret"></code>
            <div id="backup-codes-section" class="hidden">
                <div id="backup-codes-list"></div>
            </div>
            <input id="2fa-confirm-code" />
            <div class="error-message" id="2fa-error"></div>
        </div>
    `;
    PlexiAPI.baseUrl = 'https://plexichat.example';
    toasts.length = 0;
    const form = win.document.getElementById('edit-form');
    form.addEventListener('submit', handleEditSubmit);
    showEditModal('2fa-password');
    return form;
}

async function flush() {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    await new Promise((resolve) => { setTimeout(resolve, 0); });
}

async function submitPassword(form, value) {
    win.document.getElementById('edit-input').value = value;
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
}

function fieldState() {
    const input = win.document.getElementById('edit-input');
    const error = win.document.getElementById('edit-error');
    const describedBy = input.getAttribute('aria-describedby') || '';
    return {
        modalHidden: win.document.getElementById('edit-modal').classList.contains('hidden'),
        errorText: (error.textContent || '').trim(),
        role: error.getAttribute('role'),
        invalid: input.getAttribute('aria-invalid') === 'true',
        associated: describedBy.split(/\s+/).filter(Boolean).includes('edit-error'),
        focused: win.document.activeElement === input,
        value: input.value,
    };
}

test('a 401 reopening the gate flags, links and focuses the password field', async () => {
    const form = mount();
    PlexiAPI.enable2FA = async () => ({ error: { code: 401, message: 'Invalid password' } });

    await submitPassword(form, 'wrong-password');

    const s = fieldState();
    assert.equal(s.modalHidden, false, 'the password gate is reopened, not left closed');
    assert.equal(s.errorText, 'Invalid password', 'the rejection stays visible in the reopened gate');
    assert.equal(s.role, 'alert', 'the visible error is announced via role=alert');
    assert.equal(s.invalid, true, 'the password field is flagged aria-invalid=true');
    assert.equal(s.associated, true, 'aria-describedby links the field to the visible error');
    assert.equal(s.focused, true, 'focus moves to the password field to correct');
    assert.equal(s.value, '', 'the rejected password is not left sitting in the reopened gate');
    assert.equal(toasts.some((t) => t.message === 'Invalid password' && t.type === 'error'), true,
        'the existing error toast is retained');
});

test('correcting the reopened password clears its invalid flag and the message', async () => {
    const form = mount();
    PlexiAPI.enable2FA = async () => ({ error: { code: 401, message: 'Invalid password' } });
    await submitPassword(form, 'wrong-password');
    assert.equal(fieldState().invalid, true, 'precondition: the field is flagged');

    const input = win.document.getElementById('edit-input');
    input.value = 'another-try';
    input.dispatchEvent(new win.Event('input', { bubbles: true }));

    const s = fieldState();
    assert.equal(s.invalid, false, 'aria-invalid is removed on correction');
    assert.equal(s.associated, false, 'a stale aria-describedby link is not left behind');
    assert.equal(s.errorText, '', 'the inline error clears on correction');
});

test('a 409 stays toast-only: modal closed and the password field not flagged', async () => {
    const form = mount();
    PlexiAPI.enable2FA = async () => ({ error: { code: 409, message: 'Already enabled' } });

    await submitPassword(form, 'correct-password');

    const s = fieldState();
    assert.equal(s.modalHidden, true, 'the gate stays closed on a 409');
    assert.equal(s.invalid, false, 'a correct password is not marked invalid on a 409');
    assert.equal(s.errorText, '', 'no field error is painted on a 409');
    assert.equal(toasts.some((t) => t.message === '2FA is already enabled' && t.type === 'error'), true,
        'the 409 is still surfaced as a toast');
});

test('a 500 stays toast-only and does not blame the password field', async () => {
    const form = mount();
    PlexiAPI.enable2FA = async () => ({ error: { code: 500, message: 'Internal server error' } });

    await submitPassword(form, 'correct-password');

    const s = fieldState();
    assert.equal(s.modalHidden, true, 'the gate stays closed on a 500');
    assert.equal(s.invalid, false, 'a server fault does not flag the password field');
    assert.equal(toasts.some((t) => t.message === 'Internal server error' && t.type === 'error'), true,
        'the 500 is still surfaced as a toast');
});

test('a network failure stays toast-only and does not blame the password field', async () => {
    const form = mount();
    PlexiAPI.enable2FA = async () => { throw new Error('fetch failed'); };

    await submitPassword(form, 'correct-password');

    const s = fieldState();
    assert.equal(s.modalHidden, true, 'the gate stays closed on a network failure');
    assert.equal(s.invalid, false, 'a network failure does not flag the password field');
    assert.equal(
        toasts.some((t) => t.type === 'error' && t.message.indexOf('fetch failed') !== -1), true,
        'the network failure is still surfaced as a toast');
});

test('a successful enable still closes the gate and reveals the setup panel', async () => {
    const form = mount();
    PlexiAPI.enable2FA = async () => ({
        qr_uri: 'otpauth://totp/PlexiChat:user?secret=JBSWY3DPEHPK3PXP',
        secret: 'JBSWY3DPEHPK3PXP',
        backup_codes: ['ABCD-1234'],
    });

    await submitPassword(form, 'correct-password');

    assert.equal(fieldState().modalHidden, true, 'the gate closes on success, as before');
    assert.equal(fieldState().invalid, false, 'no field error on success');
    assert.equal(
        win.document.getElementById('2fa-setup-container').classList.contains('hidden'), false,
        'the setup panel is revealed on success');
    assert.equal(win.document.getElementById('2fa-secret').textContent, 'JBSWY3DPEHPK3PXP',
        'the fresh secret is rendered on success');
});
