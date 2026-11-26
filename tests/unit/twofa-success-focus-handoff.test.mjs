/**
 * 2FA success must not strand keyboard focus on a hidden panel.
 *
 * handleDisable2FA()/handleConfirm2FA() disable their submit button for the
 * async round trip and, on success, hide the whole panel that contains it.
 * Disabling blurs the focused button; hiding the panel then leaves keyboard
 * focus on an invisible, non-actionable control. Focus is handed to the
 * revealed action in #2fa-actions instead.
 *
 * Assertions are scalar (activeElement id, class/attribute text, source
 * contracts) -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.showToast = () => {};
win.renderInlineLoading = (text) => `<span>${text}</span>`;
win.renderSpinner = (size) => `<span class="spinner ${size}"></span>`;
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { handleDisable2FA, handleConfirm2FA } = await import(
    '../../src/js/settings/security/twofa.js'
);

const twofaSrc = readFileSync(
    new URL('../../src/js/settings/security/twofa.js', import.meta.url),
    'utf8'
);

function mount(kind) {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.AppState = win.AppState;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;

    document.body.innerHTML = `
        <div id="2fa-status"></div>
        <div id="2fa-actions">
            <button class="btn btn-secondary" id="setup-2fa-btn">Enable 2FA</button>
        </div>
        <div id="2fa-setup-container" class="hidden">
            <img id="2fa-qr-code" alt="2FA QR Code" />
            <code id="2fa-secret"></code>
            <div id="backup-codes-section" class="hidden">
                <div id="backup-codes-list"></div>
            </div>
            <form id="confirm-2fa-form">
                <input id="2fa-confirm-code" />
                <div id="2fa-error"></div>
                <button type="submit">Confirm &amp; Enable 2FA</button>
            </form>
        </div>
        <div id="2fa-disable-container" class="hidden">
            <form id="disable-2fa-form">
                <input id="disable-2fa-password" />
                <input id="disable-2fa-code" />
                <div id="disable-2fa-error"></div>
                <button type="submit">Disable</button>
            </form>
        </div>
    `;

    const form = document.getElementById(
        kind === 'confirm' ? 'confirm-2fa-form' : 'disable-2fa-form'
    );
    const panel = document.getElementById(
        kind === 'confirm' ? '2fa-setup-container' : '2fa-disable-container'
    );
    panel.classList.remove('hidden');
    const button = form.querySelector('button[type="submit"]');
    button.focus();
    assert.equal(document.activeElement, button, 'submit button focused before request');
    return { form, panel, button };
}

async function exercise(kind, handler, apiMethod) {
    const { form, panel } = mount(kind);
    const originalMethod = PlexiAPI[apiMethod];
    const originalStatus = PlexiAPI.get2FAStatus;
    PlexiAPI[apiMethod] = async () => ({});
    PlexiAPI.get2FAStatus = async () => ({ enabled: kind === 'confirm' });
    try {
        if (kind === 'confirm') document.getElementById('2fa-confirm-code').value = '123456';
        else {
            document.getElementById('disable-2fa-password').value = 'pw';
            document.getElementById('disable-2fa-code').value = '123456';
        }

        await handler({ target: form, preventDefault() {} });

        assert.match(panel.className, /hidden/, 'panel is hidden on success');
        assert.notEqual(
            document.getElementById('2fa-actions').className,
            'hidden',
            'the replacement action is revealed'
        );
        assert.equal(
            document.activeElement?.id,
            'setup-2fa-btn',
            'focus moves to the revealed action, not to a hidden control'
        );
    } finally {
        PlexiAPI[apiMethod] = originalMethod;
        PlexiAPI.get2FAStatus = originalStatus;
    }
}

test('disable 2FA success moves focus to the revealed action', async () => {
    await exercise('disable', handleDisable2FA, 'disable2FA');
});

test('confirm 2FA success moves focus to the revealed action', async () => {
    await exercise('confirm', handleConfirm2FA, 'confirm2FA');
});

test('both 2FA handlers source-fence the focus handoff', () => {
    assert.match(twofaSrc, /function focusRevealed2FAAction\(containerId, focusedBefore\)/);
    for (const [fn, panel] of [
        ['handleDisable2FA', '2fa-disable-container'],
        ['handleConfirm2FA', '2fa-setup-container'],
    ]) {
        const start = twofaSrc.indexOf(`export async function ${fn}(e) {`);
        assert.notEqual(start, -1, `${fn} exists`);
        const next = twofaSrc.indexOf('\nexport ', start + 10);
        const body = twofaSrc.slice(start, next === -1 ? undefined : next);
        assert.match(body, /const focusedBefore = document\.activeElement;/);
        assert.match(
            body,
            new RegExp(`focusRevealed2FAAction\\('${panel}', focusedBefore\\)`)
        );
    }
});
