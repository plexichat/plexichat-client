// Runtime config bootstrap shared by the standalone entry pages. Runs
// synchronously (classic script, before the deferred theme module) so
// PLEXICHAT_DEFAULT_SERVER and PLEXICHAT_VERSION are available to anything
// that reads them during startup.
var _pcCfg = window.PLEXICHAT_CONFIG || {};
window.PLEXICHAT_DEFAULT_SERVER = _pcCfg.serverUrl || "";
window.PLEXICHAT_VERSION = _pcCfg.version || window.PLEXICHAT_VERSION || "";
if (window.PLEXICHAT_LAYOUT_MODE) {
    if (
        window.PlexiTheme &&
        typeof window.PlexiTheme.applyLayoutClass === "function"
    ) {
        window.PlexiTheme.applyLayoutClass(
            document.body,
            window.PLEXICHAT_LAYOUT_MODE,
        );
    } else {
        document.body.classList.add(
            "theme-" + window.PLEXICHAT_LAYOUT_MODE,
        );
        document.body.dataset.layoutMode =
            window.PLEXICHAT_LAYOUT_MODE;
    }
}
