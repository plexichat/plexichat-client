/**
 * Plexichat UI Utilities - Server capabilities
 */

window.PLEXICHAT_CAPABILITIES = window.PLEXICHAT_CAPABILITIES || {
    avatars: {
        default_colors: ['#e94560', '#4ade80', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6']
    }
};

export async function loadServerCapabilities() {
    if (typeof PlexiAPI === 'undefined') return;

    try {
        const caps = await PlexiAPI.getCapabilities();
        if (caps && !caps.error) {
            window.PLEXICHAT_CAPABILITIES = caps;
            console.log('Server capabilities loaded');
        }
    } catch (err) {
        console.warn('Failed to load server capabilities:', err);
    }
}
