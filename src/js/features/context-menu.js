export function getMessageContextMenuItems(message) {
    // Bookmarks: the server serves POST/DELETE/GET
    // /api/v1/features/bookmarks, so the item opens the real modal again.
    // bookmarks.js tells the user to right-click a message to bookmark one,
    // which only works while this entry point exists.
    const items = [
        { label: 'Forward', action: 'forward', icon: 'share', handler: () => PlexiFeatures.showForwardModal(message) },
        { label: 'Bookmark', action: 'bookmark', icon: 'bookmark', handler: () => PlexiFeatures.addBookmarkFromMessage(message) },
        { separator: true },
        { label: 'Report', action: 'report-enhanced', icon: 'flag', handler: () => PlexiFeatures.showEnhancedReportModal(message) },
    ];
    return items;
}
