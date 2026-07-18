/**
 * Plexichat UI Utilities - Timestamp formatting
 */

export function formatTimestamp(timestamp, short = false, allowFuture = false) {
    if (!timestamp) return '';
    // Standardize to milliseconds if it's in seconds
    const normalizedTimestamp = timestamp < 10000000000 ? timestamp * 1000 : timestamp;
    const date = new Date(normalizedTimestamp);

    if (short) {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }

    const now = new Date();
    const diff = now - date;

    if (diff < 0) {
        const absDiff = Math.abs(diff);
        if (!allowFuture) {
            if (absDiff < 300000) return 'Just now';
            return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
        }
        if (absDiff < 60000) return 'In less than a minute';
        if (absDiff < 3600000) return `In ${Math.floor(absDiff / 60000)}m`;
        if (absDiff < 86400000) return `In ${Math.floor(absDiff / 3600000)}h`;
        return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    }

    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (diff < 604800000) return date.toLocaleDateString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}
