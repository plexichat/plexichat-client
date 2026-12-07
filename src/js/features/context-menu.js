export function getMessageContextMenuItems(message) {
    // Bookmarks: the server serves POST/DELETE/GET
    // /api/v1/features/bookmarks, so the item opens the real modal again.
    // bookmarks.js tells the user to right-click a message to bookmark one,
    // which only works while this entry point exists.
    //
    // Reminders: the "Remind me" submenu presets map to the server's closed
    // preset set (see features/reminders.js dueAtForPreset); each child sends
    // its preset plus the locally resolved due instant.
    const items = [
        { label: 'Forward', action: 'forward', icon: 'share', handler: () => PlexiFeatures.showForwardModal(message) },
        { label: 'Bookmark', action: 'bookmark', icon: 'bookmark', handler: () => PlexiFeatures.addBookmarkFromMessage(message) },
        { label: 'Save as snippet', action: 'save-snippet', icon: 'lightning', handler: () => PlexiFeatures.saveMessageAsSnippet(message) },
        {
            label: 'Remind me',
            action: 'remind-me',
            icon: 'alarm',
            children: [
                { label: 'In 1 hour', action: 'remind-one-hour', handler: () => PlexiFeatures.addReminderFromMessage(message, 'one_hour') },
                { label: 'Tomorrow', action: 'remind-tomorrow', handler: () => PlexiFeatures.addReminderFromMessage(message, 'tomorrow') },
                { label: 'Next week', action: 'remind-next-week', handler: () => PlexiFeatures.addReminderFromMessage(message, 'next_week') },
            ],
        },
        { separator: true },
        { label: 'Report', action: 'report-enhanced', icon: 'flag', handler: () => PlexiFeatures.showEnhancedReportModal(message) },
    ];
    return items;
}
