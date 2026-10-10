export function getMessageContextMenuItems(message) {
    // Bookmark removed: the server has no bookmarks endpoints (see README's
    // "features do not exist" list); the menu item only produced error toasts.
    const items = [
        { label: 'Forward', action: 'forward', icon: 'share', handler: () => PlexiFeatures.showForwardModal(message) },
        { separator: true },
        { label: 'Report', action: 'report-enhanced', icon: 'flag', handler: () => PlexiFeatures.showEnhancedReportModal(message) },
    ];
    return items;
}