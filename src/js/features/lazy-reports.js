/**
 * Lazy Report / Audit-Log modal adapters for the chat shell.
 *
 * features/index.js used to import ./reports.js statically through the chat
 * entry (entry-main.js -> ./features). That put the report dialog and the
 * audit-log renderer -- including their bounded-list row machinery -- on
 * every chat load, although both views are opened rarely: the Report item in
 * a message context menu and the "My Audit Logs" button in settings.
 *
 * The PlexiFeatures methods below stay available synchronously, so the DOM
 * wiring and every legacy call site keep working. The view chunk is fetched
 * on first open behind one cached dynamic import; a transient load failure
 * clears the cache so the next open retries.
 */

let pending = null;

function loadReports() {
    if (!pending) {
        pending = import('./reports.js')
            .catch((error) => {
                pending = null; // retry after a transient chunk-load failure
                throw error;
            });
    }
    return pending;
}

function onDemand(name) {
    return (...args) => loadReports().then((module) => module[name](...args));
}

// Same names as reports.js so PlexiFeatures and legacy callers are unchanged.
const reports = {
    showEnhancedReportModal: onDemand('showEnhancedReportModal'),
    showUserAuditLogsModal: onDemand('showUserAuditLogsModal'),
    _renderAuditLogEntries: onDemand('_renderAuditLogEntries'),
};

export { reports, loadReports };
