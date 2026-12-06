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
    var configuredUrl = (cfg.serverUrl || "").trim();
    var hideField = cfg.hideServerField === true;
    var serverInput = document.getElementById("server-address");
    var serverGroup = document.getElementById("server-address-group");

    if (serverInput) {
        serverInput.value =
            configuredUrl ||
            readStored("plexichat_server_url") ||
            readStored("plexichat_server_address") ||
            "";
    }

    if (configuredUrl) {
        writeStored("plexichat_server_url", configuredUrl);
    }

    if (serverGroup && hideField) {
        serverGroup.style.display = "none";
    }
})();
