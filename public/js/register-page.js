// Web storage can be refused (private mode, policy). The sign-up form still has
// to prefill and hide its server field, so both helpers swallow the refusal.
function readStored(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStored(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // The field works without a remembered address.
    }
}

// The server address is both shown in the field and persisted for the other
// entry pages (including the OAuth callback), so validate every source with the
// same rules config-bootstrap applies to PLEXICHAT_DEFAULT_SERVER. A tampered
// config or a poisoned stored value must never be displayed as a look-alike
// authority or written back to storage.
function isValidServerUrl(value) {
    if (window.PlexiTheme && typeof window.PlexiTheme.isValidServerUrl === "function") {
        return window.PlexiTheme.isValidServerUrl(value);
    }
    if (typeof value !== "string") return false;
    var candidate = value.trim();
    if (!candidate || /^[\\/]{2}/.test(candidate)) return false;
    for (var i = 0; i < candidate.length; i += 1) {
        var code = candidate.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return false;
    }
    // http(s) treats a backslash as a slash, so `https:\evil.example` resolves
    // to `https://evil.example/`. Never prefill or persist a look-alike
    // authority: it would poison the other entry pages' server address.
    if (candidate.includes("\\")) return false;
    try {
        var base = (window.location && window.location.href)
            ? window.location.href
            : "https://localhost/";
        var parsed = new URL(candidate, base);
        return (parsed.protocol === "http:" || parsed.protocol === "https:")
            && !!parsed.hostname && !parsed.username && !parsed.password;
    } catch {
        return false;
    }
}

function readValidStoredServer() {
    var value = readStored("plexichat_server_url") || readStored("plexichat_server_address") || "";
    return isValidServerUrl(value) ? String(value).trim() : "";
}

// Pre-fill invite code and server address from URL params
(function () {
    var params = new URLSearchParams(window.location.search);
    var inviteCode = params.get("invite");
    if (inviteCode) {
        var el = document.getElementById("invite-code");
        if (el) el.value = inviteCode;
        document.querySelector(".auth-header h1").textContent =
            "You're Invited!";
        document.querySelector(".auth-header p").textContent =
            "Create an account to get started";
    }

    var cfg = window.PLEXICHAT_CONFIG || {};
    var configuredUrl = isValidServerUrl(cfg.serverUrl) ? String(cfg.serverUrl).trim() : "";
    var hideField = cfg.hideServerField === true;
    var serverInput = document.getElementById("server-address");
    var serverGroup = document.getElementById("server-address-group");

    if (serverInput) {
        serverInput.value = configuredUrl || readValidStoredServer();
    }

    if (configuredUrl) {
        writeStored("plexichat_server_url", configuredUrl);
    }

    if (serverGroup && hideField) {
        serverGroup.style.display = "none";
    }
})();
