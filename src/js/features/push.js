
import { retryWhenTransient } from '../api/retry.js';
import { readStorage, writeStorage, removeStorage } from '../storage.js';
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';
import { openModal, closeModal } from '../ui/modal.js';

// Push token rows are built from server-controlled fields (platform,
// token_hint, device_id, id) interpolated into an innerHTML template. Use the
// statically imported escapers, never the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges, which a page script or DOM clobbering can
// replace with identity functions to inject markup or break out of
// data-token-id.



export async function registerPushNotifications() {
    if (!('Notification' in window)) {
        window.showToast('Browser does not support push notifications', 'error');
        return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
        window.showToast('Notification permission denied', 'error');
        return;
    }

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        window.showToast('Push notifications not supported in this browser', 'error');
        return;
    }

    try {
        const registration = await navigator.serviceWorker.ready;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
            });
        }

        const sub = subscription.toJSON();
        const deviceId =
            readStorage('plexi_device_id') ||
            ('web-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now()));
        const deviceRemembered = writeStorage('plexi_device_id', deviceId);

        const res = await PlexiAPI.registerPushToken(
            sub.endpoint,
            'web',
            deviceId,
            null,
            sub.keys ? sub.keys.p256dh : null,
            sub.keys ? sub.keys.auth : null
        );
        if (res && res.success) {
            // Persist the endpoint so the Disable flow can find it later. When
            // the browser refuses storage the endpoint is gone at the next
            // reload and the Disable flow has nothing to unregister, so report
            // that now instead of leaving a subscription nothing can reach.
            const endpointRemembered = writeStorage('plexi_push_token', sub.endpoint);
            if (endpointRemembered && deviceRemembered) {
                window.showToast('Push token registered!', 'success');
            } else {
                window.showToast(
                    'Push notifications are on, but this browser blocks storage, so they cannot be turned off from here. Disable them from a browser that stores data.',
                    'info'
                );
            }
        } else {
            window.showToast('Failed to register push notifications', 'error');
        }
    } catch (err) {
        console.warn('Push registration failed:', err);
        window.showToast('Failed to register push notifications', 'error');
    }
}

export async function showPushSettingsModal() {
    let modal = document.getElementById('push-settings-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'push-settings-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="push-settings-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="push-settings-modal-title"><i class="ph ph-bell"></i> Push Notifications</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div id="push-settings-loading">${renderLoadingBlock('Loading settings...')}</div>
                    <div id="push-settings-content" class="hidden" aria-live="polite"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // The dialog is routed through the shared openModal/closeModal stack,
        // which captures/restores the opener and owns Escape and Tab
        // containment. `_focusFirst` stays as a small local helper so focus
        // lands on a real control (not the modal wrapper) on every open.
        const FOCUSABLE_SELECTOR = [
            'a[href]',
            'button:not([disabled])',
            'input:not([disabled]):not([type="hidden"])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            '[tabindex]:not([tabindex="-1"])',
        ].join(', ');
        modal._focusFirst = () => {
            const target = Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR)).find(
                (el) => !el.disabled
                    && el.getAttribute('aria-hidden') !== 'true'
                    && !el.closest('[hidden]')
                    && !el.closest('[aria-hidden="true"]'),
            ) || modal;
            if (typeof target.focus === 'function') target.focus();
        };
        const close = () => closeModal('push-settings-modal');
        modal._close = close;

        // Escape is the standard dismissal key for a role="dialog". Once
        // setupModalCloseHandlers() has run (the normal app path), the central
        // listener owns Escape for the topmost stacked dialog, so defer to it.
        // This local listener remains active only for hosts/tests that open the
        // dialog without the central handlers, keeping Escape dismissal there.
        document.addEventListener('keydown', (e) => {
            if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
            if (e.key !== 'Escape') return;
            if (modal.classList.contains('hidden')) return;
            e.preventDefault();
            close();
        });

        modal.querySelector('.modal-overlay').addEventListener('click', close);
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    }

    // A same-dialog refresh (enable/disable/remove) re-enters this function
    // while the dialog is still visible; do not replace the real opener with a
    // control inside the dialog on that path.
    // Same-dialog refresh re-enters while the dialog is still stacked;
    // openModal keeps the opener captured on the first open in that case.
    openModal('push-settings-modal');
    modal._focusFirst();
    const loadingEl = modal.querySelector('#push-settings-loading');
    const contentEl = modal.querySelector('#push-settings-content');
    loadingEl.classList.remove('hidden');
    contentEl.classList.add('hidden');

    const supported = 'Notification' in window;
    let permission = 'default';
    if (supported) permission = Notification.permission;

    loadingEl.classList.add('hidden');
    contentEl.classList.remove('hidden');

    contentEl.innerHTML = `
        <div class="form-group" role="group" aria-labelledby="push-browser-notifications-label">
            <label id="push-browser-notifications-label">Browser Notifications</label>
            <p class="settings-description">
                ${supported
                    ? `Current status: <strong>${permission}</strong>. ${permission === 'default' ? 'Click below to request permission.' : permission === 'granted' ? 'Notifications are enabled.' : 'Notifications are blocked. Please enable in browser settings.'}`
                    : 'Your browser does not support push notifications.'}
            </p>
            ${supported && permission === 'default' ? '<button class="btn btn-primary" id="request-push-perm-btn">Enable Notifications</button>' : ''}
            ${supported && permission === 'granted' ? '<button class="btn btn-secondary" id="disable-push-btn">Disable Push Notifications</button>' : ''}
        </div>
        <div class="form-group" role="group" aria-labelledby="push-registered-devices-label">
            <label id="push-registered-devices-label">Registered Devices</label>
            <div id="push-devices-list" aria-live="polite">${renderLoadingBlock('Loading devices...')}</div>
        </div>
    `;

    const requestBtn = contentEl.querySelector('#request-push-perm-btn');
    if (requestBtn) {
        requestBtn.addEventListener('click', async () => {
            requestBtn.disabled = true;
            requestBtn.dataset.originalText = 'Enable Notifications';
            requestBtn.innerHTML = window.renderSpinner('xs') + ' Requesting...';
            try {
                const perm = await Notification.requestPermission();
                if (perm === 'granted') {
                    if (typeof showToast === 'function') window.showToast('Notifications enabled!', 'success');
                    showPushSettingsModal();
                } else {
                    requestBtn.disabled = false;
                    requestBtn.innerHTML = 'Enable Notifications';
                    if (typeof showToast === 'function') window.showToast('Permission denied', 'error');
                }
            } catch {
                if (typeof showToast === 'function') window.showToast('Failed to request permission', 'error');
                // The prompt can reject instead of resolving with 'denied'.
                // Without this the button stayed disabled with its spinner
                // and "Requesting..." label forever, with no way to retry.
                requestBtn.disabled = false;
                requestBtn.innerHTML = requestBtn.dataset.originalText || 'Enable Notifications';
            }
        });
    }

    const disableBtn = contentEl.querySelector('#disable-push-btn');
    if (disableBtn) {
        disableBtn.addEventListener('click', async () => {
            disableBtn.disabled = true;
            disableBtn.textContent = 'Disabling...';
            try {
                const token = readStorage('plexi_push_token');
                if (token) {
                    // Unregistering is idempotent, so a transient failure is
                    // retried once before the flow reports it.
                    const res = await retryWhenTransient(() =>
                        PlexiAPI.unregisterPushToken(token)
                    );
                    // PlexiAPI resolves with {error} rather than throwing, so
                    // the catch below never saw a refused unregister: the local
                    // token was dropped and "disabled" reported while the
                    // server still held the endpoint. Answer the error and keep
                    // the token so a retry can still find it.
                    if (res && res.error) {
                        if (typeof showToast === 'function') window.showToast('Failed to disable: ' + res.error.message, 'error');
                        disableBtn.disabled = false;
                        disableBtn.textContent = 'Disable Push Notifications';
                        return;
                    }
                    removeStorage('plexi_push_token');
                }
                if (typeof showToast === 'function') window.showToast('Push notifications disabled', 'success');
                showPushSettingsModal();
            } catch {
                if (typeof showToast === 'function') window.showToast('Failed to disable', 'error');
                disableBtn.disabled = false;
                disableBtn.textContent = 'Disable Push Notifications';
            }
        });
    }

    const devicesEl = contentEl.querySelector('#push-devices-list');
    // The devices list shows a spinner while the token request is in flight,
    // but a visual spinner alone does not tell assistive tech that the region
    // is updating. Mark the container busy until every settle path has painted
    // the real rows (or the load error).
    if (devicesEl) devicesEl.setAttribute('aria-busy', 'true');
    try {
        try {
            const result = await PlexiAPI.listPushTokens();
            // request() resolves a refusal as {error} instead of throwing, so
            // without this guard a failed list fell through to the empty
            // branch and told the user "No devices registered." while the
            // server still held their devices. Treat it as a failed load.
            if (result && result.error) {
                throw new Error(result.error.message || 'Failed to load push devices');
            }
            const tokens = (result && result.tokens) || [];
            if (tokens.length === 0) {
                devicesEl.innerHTML = '<p class="settings-description">No devices registered.</p>';
            } else {
                devicesEl.innerHTML = tokens.map((t, i) => {
                    // List responses are sanitized: no raw token — only the
                    // row id and a short token_hint for labeling.
                    const hint = t.token_hint || (t.device_id ? String(t.device_id) : null);
                    const label = t.platform
                        ? `${t.platform} · ${hint || 'device ' + (i + 1)}`
                        : (hint || `Device ${i + 1}`);
                    return `
                    <div class="feature-list-item">
                        <span>${escapeHtml(label)}</span>
                        <button class="btn btn-secondary btn-sm unregister-device-btn" data-token-id="${escapeAttribute(String(t.id ?? ''))}">Remove</button>
                    </div>
                    `;
                }).join('');
                devicesEl.querySelectorAll('.unregister-device-btn').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        btn.disabled = true;
                        try {
                            const res = await retryWhenTransient(() =>
                                PlexiAPI.unregisterPushTokenById(btn.dataset.tokenId)
                            );
                            // Same as the disable flow: a refused removal comes
                            // back as {error} rather than throwing, so without
                            // this the row vanished and "removed" was claimed
                            // while the device stayed registered.
                            if (res && res.error) {
                                if (typeof showToast === 'function') window.showToast('Failed to remove device: ' + res.error.message, 'error');
                                btn.disabled = false;
                                return;
                            }
                            if (typeof showToast === 'function') window.showToast('Device removed', 'success');
                            showPushSettingsModal();
                        } catch {
                            if (typeof showToast === 'function') window.showToast('Failed to remove device', 'error');
                            btn.disabled = false;
                        }
                    });
                });
            }
        } catch {
            devicesEl.innerHTML = '<p class="settings-description push-devices-load-error">Error loading devices.</p>';
        }
    } catch {
        devicesEl.innerHTML = '<p class="settings-description push-devices-load-error">Error loading devices.</p>';
    } finally {
        if (devicesEl) devicesEl.setAttribute('aria-busy', 'false');
    }
}