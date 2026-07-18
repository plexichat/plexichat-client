import { showToast } from './utils.js';

export async function showThreadSlowmodeDialog(channelOrThreadId) {
    const isChannel = AppState.currentServer && AppState.channels[AppState.currentServer.id]?.some(
        c => String(c.id) === String(channelOrThreadId)
    );

    let currentMs = 0;
    if (isChannel) {
        const current = await PlexiAPI.getChannelSlowmode(channelOrThreadId);
        currentMs = current?.slowmode_seconds ? current.slowmode_seconds * 1000 : 0;
    } else {
        const current = await PlexiAPI.getThreadSlowmode(channelOrThreadId);
        currentMs = current?.slowmode?.interval_ms || 0;
    }

    const intervals = [
        { label: 'Off', ms: 0 },
        { label: '5 seconds', ms: 5000 },
        { label: '10 seconds', ms: 10000 },
        { label: '30 seconds', ms: 30000 },
        { label: '1 minute', ms: 60000 },
        { label: '5 minutes', ms: 300000 },
        { label: '15 minutes', ms: 900000 },
        { label: '1 hour', ms: 3600000 },
    ];

    const items = intervals.map(i => ({
        label: i.label,
        icon: i.ms === currentMs ? 'check' : undefined,
        action: `slowmode_${i.ms}`,
        handler: async () => {
            let result;
            if (isChannel) {
                result = await PlexiAPI.setChannelSlowmode(channelOrThreadId, Math.floor(i.ms / 1000));
            } else {
                result = await PlexiAPI.setThreadSlowmode(channelOrThreadId, i.ms);
            }
            if (result.error) {
                if (typeof showToast === 'function') showToast('Failed: ' + result.error.message, 'error');
            } else {
                if (typeof showToast === 'function') showToast(`Slowmode set to ${i.label}`, 'success');
            }
        }
    }));

    if (typeof ContextMenu !== 'undefined') {
        ContextMenu.show(window.innerWidth / 2 - 100, window.innerHeight / 2 - 100, items);
    }
}