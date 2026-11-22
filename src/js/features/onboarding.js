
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
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
    }

    const presetIcons = {
        community: '<i class="ph ph-users"></i>', gaming: '<i class="ph ph-game-controller"></i>', education: '<i class="ph ph-book-open"></i>',
        business: '<i class="ph ph-briefcase"></i>', open_source: '<i class="ph ph-code"></i>',
    };

    const grid = modal.querySelector('#onboarding-presets-grid');
    grid.innerHTML = presets.map(preset => `
        <div class="feature-preset-card" data-preset="${escapeAttribute(preset.key || preset)}">
            <div class="feature-preset-icon">${presetIcons[preset.key || preset] || '<i class="ph ph-target"></i>'}</div>
            <div class="feature-preset-name">${escapeHtml(preset.name || preset.key || preset)}</div>
            <div class="feature-preset-desc">${escapeHtml(preset.description || 'Quick setup for your server')}</div>
            <button class="btn btn-primary btn-sm feature-apply-preset-btn" data-preset="${escapeAttribute(preset.key || preset)}" aria-label="Apply ${escapeAttribute(preset.name || preset.key || preset)} preset">Apply</button>
        </div>
    `).join('');

    grid.querySelectorAll('.feature-apply-preset-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const presetKey = btn.dataset.preset;
            if (!confirm(`Apply the "${presetKey}" preset? This will set up onboarding steps for your server.`)) return;

            const result = await PlexiAPI.applyOnboardingPreset(serverId, presetKey);
            if (result.error) {
                window.showToast('Failed: ' + result.error.message, 'error');
            } else {
                window.showToast('Preset applied!', 'success');
                modal.classList.add('hidden');
            }
        });
    });

    modal.classList.remove('hidden');
}