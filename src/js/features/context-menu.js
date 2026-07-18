export function getMessageContextMenuItems(message) {
    const items = [
        { label: 'Bookmark', action: 'bookmark', icon: 'bookmark', handler: () => PlexiFeatures.addBookmarkFromMessage(message) },
        { label: 'Forward', action: 'forward', icon: 'share', handler: () => PlexiFeatures.showForwardModal(message) },
        { separator: true },
        { label: 'Report', action: 'report-enhanced', icon: 'flag', handler: () => PlexiFeatures.showEnhancedReportModal(message) },
    ];
    return items;
}