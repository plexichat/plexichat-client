
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';
import { openModal, closeModal } from '../ui/modal.js';

// Preset keys, names and descriptions are server-controlled and are rendered
// into the innerHTML template below. Use the statically imported escapers,
// never the mutable `window.escapeHtml` / `window.escapeAttribute` bridges:
// clobbering them with identity functions turns the template into a stored-XSS
// sink and can break out of the data-preset / aria-label attributes.

export async function showOnboardingPresets(serverId) {
    const result = await PlexiAPI.listOnboardingPresets();
    if (result.error) {
        window.showToast('Failed to load presets: ' + result.error.message, 'error');
        return;
    }

    const presets = result.presets || result || [];
    let modal = document.getElementById('onboarding-presets-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'onboarding-presets-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="onboarding-presets-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="onboarding-presets-modal-title"><i class="ph ph-target"></i> Onboarding Presets</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <p class="settings-description">Choose a preset to quickly set up your server with recommended onboarding steps.</p>
                    <div id="onboarding-presets-grid" class="feature-presets-grid" aria-live="polite"></div>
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
        const close = () => closeModal('onboarding-presets-modal');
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

    const presetIcons = {
        community: '<i class="ph ph-users"></i>', gaming: '<i class="ph ph-game-controller"></i>', education: '<i class="ph ph-book-open"></i>',
        business: '<i class="ph ph-briefcase"></i>', open_source: '<i class="ph ph-code"></i>',
    };

    const grid = modal.querySelector('#onboarding-presets-grid');
    grid.innerHTML = presets.map(preset => {
        // `preset.key` is server-controlled. A bare lookup on the icon map
        // resolves inherited keys (`__proto__`, `constructor`, or any key a
        // prototype-pollution gadget planted on Object.prototype), which would
        // interpolate an arbitrary value as live markup. Only the five known,
        // developer-authored icons may ever reach this innerHTML position.
        const key = preset.key || preset;
        const icon = typeof key === 'string' && Object.prototype.hasOwnProperty.call(presetIcons, key)
            ? presetIcons[key]
            : '<i class="ph ph-target"></i>';
        return `
        <div class="feature-preset-card" data-preset="${escapeAttribute(key)}">
            <div class="feature-preset-icon">${icon}</div>
            <div class="feature-preset-name">${escapeHtml(preset.name || preset.key || preset)}</div>
            <div class="feature-preset-desc">${escapeHtml(preset.description || 'Quick setup for your server')}</div>
            <button class="btn btn-primary btn-sm feature-apply-preset-btn" data-preset="${escapeAttribute(preset.key || preset)}" aria-label="Apply ${escapeAttribute(preset.name || preset.key || preset)} preset">Apply</button>
        </div>
        `;
    }).join('');

    grid.querySelectorAll('.feature-apply-preset-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const presetKey = btn.dataset.preset;
            if (!confirm(`Apply the "${presetKey}" preset? This will set up onboarding steps for your server.`)) return;

            const result = await PlexiAPI.applyOnboardingPreset(serverId, presetKey);
            if (result.error) {
                window.showToast('Failed: ' + result.error.message, 'error');
            } else {
                window.showToast('Preset applied!', 'success');
                modal._close();
            }
        });
    });

    openModal('onboarding-presets-modal');
    modal._focusFirst();
}