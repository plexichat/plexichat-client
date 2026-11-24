
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';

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
            <div class="modal-content modal-large" role="dialog" aria-modal="true">
                <div class="modal-header">
                    <h2><i class="ph ph-target"></i> Onboarding Presets</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <p class="settings-description">Choose a preset to quickly set up your server with recommended onboarding steps.</p>
                    <div id="onboarding-presets-grid" class="feature-presets-grid" aria-live="polite"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // This dialog is shown/hidden directly (it is not routed through the
        // shared openModal/closeModal stack), so it owns its focus handling.
        // Remember the opener on each open, move focus into the dialog, and put
        // it back when the dialog closes. The helpers live on the modal element
        // so repeat opens reuse the same bound handlers instead of accumulating
        // listeners.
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
        const close = () => {
            modal.classList.add('hidden');
            const previous = modal._returnFocus;
            modal._returnFocus = null;
            if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
                previous.focus();
            }
        };
        modal._close = close;

        // Escape is the standard dismissal key for a role="dialog". This dialog
        // owns its own show/hide (it is not in the shared openModal/closeModal
        // stack), so the central Escape handler never sees it. Bind one
        // document-level listener, once, that routes Escape through the same
        // close path as the × / overlay buttons -- restoring the opener's focus.
        document.addEventListener('keydown', (e) => {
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

    modal._returnFocus = document.activeElement;
    modal.classList.remove('hidden');
    modal._focusFirst();
}