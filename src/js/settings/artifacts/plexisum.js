/**
 * PlexiSum settings — render-quality preference.
 *
 * The workspace reads the effective pixel-ratio cap from localStorage
 * (`plexisum.maxPixelRatio`, where 0 disables the cap); this section exposes
 * it as a friendly select and best-effort cloud-syncs the named preference so
 * it follows the account across devices.
 */

const QUALITY_OPTIONS = [
    { value: 'auto', label: 'Auto (best)', pixelRatio: 0 },
    { value: 'balanced', label: 'Balanced', pixelRatio: 1.5 },
    { value: 'low', label: 'Low (performance)', pixelRatio: 1 },
];

function qualityForRatio(ratio) {
    const n = Number(ratio);
    if (!Number.isFinite(n) || n <= 0) return 'auto';
    if (n <= 1) return 'low';
    if (n <= 1.5) return 'balanced';
    return 'auto';
}

function syncSetting(option) {
    try {
        window.localStorage.setItem('plexisum.maxPixelRatio', String(option.pixelRatio));
    } catch (error) {
        console.warn('Could not persist PlexiSum render quality:', error);
    }
    if (window.PlexiAPI && window.PlexiAPI.updateSettings) {
        window.PlexiAPI.updateSettings({ plexisum_render_quality: option.value })
            .catch((error) => console.warn('PlexiSum settings sync failed:', error));
    }
}

export async function initPlexisumSettings() {
    const select = document.getElementById('plexisum-render-quality');
    if (!select) return;

    // A blocked storage area used to throw before the change handler was
    // attached, leaving the quality select inert; start from the auto default.
    let storedRatio = null;
    try {
        storedRatio = window.localStorage.getItem('plexisum.maxPixelRatio');
    } catch {
        // Blocked storage: qualityForRatio(null) falls back to auto.
    }
    let selected = qualityForRatio(storedRatio);
    try {
        if (window.PlexiAPI && window.PlexiAPI.getSettings) {
            const result = await window.PlexiAPI.getSettings();
            const settings = result?.settings || {};
            if (settings.plexisum_render_quality) {
                const match = QUALITY_OPTIONS.find(
                    (option) => option.value === settings.plexisum_render_quality,
                );
                if (match) selected = match.value;
            }
        }
    } catch (error) {
        console.warn('Failed to load PlexiSum settings:', error);
    }
    select.value = selected;

    select.addEventListener('change', () => {
        const option = QUALITY_OPTIONS.find((entry) => entry.value === select.value);
        if (option) syncSetting(option);
    });
}
