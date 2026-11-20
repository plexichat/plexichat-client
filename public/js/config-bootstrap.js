// Runtime config bootstrap shared by the standalone entry pages. Runs
// synchronously (classic script, before the deferred theme module) so
// PLEXICHAT_DEFAULT_SERVER and PLEXICHAT_VERSION are available to anything
// that reads them during startup.
var _pcCfg = window.PLEXICHAT_CONFIG || {};

// The injected serverUrl is concatenated into fetch/navigation targets by
// several entry pages. Refuse non-web schemes, credentials, control chars and
// protocol-relative authorities so a tampered config cannot turn those into a
// credential-exfiltration or open-redirect channel. theme-init.js may already
// have published a validated value; never overwrite it with the raw config.
function _pcIsValidServerUrl(value) {
    if (window.PlexiTheme && typeof window.PlexiTheme.isValidServerUrl === 'function') {
        return window.PlexiTheme.isValidServerUrl(value);
    }
    if (typeof value !== 'string') return false;
    var candidate = value.trim();
    if (!candidate || /^[\\/]{2}/.test(candidate)) return false;
    for (var i = 0; i < candidate.length; i += 1) {
        var code = candidate.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return false;
    }
    // http(s) treats a backslash as a slash, so `https:\evil.example` resolves
    // to `https://evil.example/`. Reject any backslash: a look-alike authority
    // would otherwise become an off-origin API/fetch target.
    if (candidate.includes('\\')) return false;
    try {
        var base = (window.location && window.location.href)
            ? window.location.href
            : 'https://localhost/';
        var parsed = new URL(candidate, base);
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
            && !!parsed.hostname && !parsed.username && !parsed.password;
    } catch {
        return false;
    }
}
if (!window.PLEXICHAT_DEFAULT_SERVER || !_pcIsValidServerUrl(window.PLEXICHAT_DEFAULT_SERVER)) {
    window.PLEXICHAT_DEFAULT_SERVER = _pcIsValidServerUrl(_pcCfg.serverUrl)
        ? _pcCfg.serverUrl.trim()
        : "";
}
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
