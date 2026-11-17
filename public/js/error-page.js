// Error details are read from the query string, which is attacker-controlled.
// Keep every reflected value on a text sink (never parsed markup) and bound it
// before it reaches the document title or the DOM, so a crafted link cannot
// inject markup, smuggle control characters, or balloon the page with an
// arbitrarily large message. Writing a missing element currently throws and
// aborts the whole script, so all DOM writes are null-safe as well.
(function () {
    var MAX_PARAM_LENGTH = 512;

    // Strip control characters and cap length. Control chars can be dropped by
    // downstream parsers (smuggling a value past a check) and have no place in
    // a human-facing error title.
    function safeParam(value) {
        if (typeof value !== "string") return "";
        var out = "";
        for (var i = 0; i < value.length && out.length < MAX_PARAM_LENGTH; i += 1) {
            var code = value.charCodeAt(i);
            if (code >= 0x20 && code !== 0x7f) out += value.charAt(i);
        }
        return out;
    }

    function setText(id, value) {
        var el = document.getElementById(id);
        if (el) el.textContent = value;
    }

    var params = new URLSearchParams(window.location.search);
    var code = safeParam(params.get("code"));
    var message = safeParam(params.get("message"));

    if (code) {
        setText("error-code", code);
        document.title = "Error " + code + " - Plexichat";
    }
    if (message) {
        setText("error-title", message);
    }

    // Provide context-specific descriptions for common codes
    var descEl = document.getElementById("error-description");
    if (!descEl) return;
    if (code === "404") {
        descEl.textContent =
            "The page you're looking for doesn't exist or has been moved. Please check the URL or return to the home page.";
    } else if (code === "500") {
        descEl.textContent =
            "Something went wrong on our end. Please try again later.";
    } else if (code === "403") {
        descEl.textContent =
            "You don't have permission to access this resource. Please log in or contact an administrator if you believe this is an error.";
    }
})();
