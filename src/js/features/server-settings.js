/**
 * Returns server settings tab items for integration with server settings modal
 * @module features/server-settings
 */

/**
 * @param {string} serverId
 * @returns {Array<{label: string, action: string, icon: string, handler: Function}>}
 */
export function getServerSettingsTabItems(serverId) {
    return [
        { label: 'Onboarding', action: 'onboarding', icon: 'sliders-horizontal', handler: () => PlexiFeatures.showOnboardingPresets(serverId) },
        { label: 'My Audit Logs', action: 'user-audit-logs', icon: 'list-checks', handler: () => PlexiFeatures.showUserAuditLogsModal(serverId) },
    ];
}