// Web storage can be refused (private mode, policy). This read happens inside
// the submit handler, so a throw meant the request was never sent and the
// button stayed enabled with no message at all.
function readStored(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

// The address chosen here is concatenated into a credentialed fetch. Validate
// every source with the same rules config-bootstrap applies to
// PLEXICHAT_DEFAULT_SERVER so a tampered config or a poisoned stored value
// cannot turn the request into a cross-origin credential-exfiltration channel.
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
    // to `https://evil.example/`. Reject any backslash so the reset request
    // cannot reach a look-alike off-origin host.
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

function resolveServerAddress() {
    var candidates = [
        window.PLEXICHAT_CONFIG && window.PLEXICHAT_CONFIG.serverUrl,
        readStored("plexichat_server_url"),
        readStored("plexichat_server_address"),
        window.PLEXICHAT_DEFAULT_SERVER,
        window.location.origin,
    ];
    for (var i = 0; i < candidates.length; i += 1) {
        var value = candidates[i];
        if (typeof value === "string" && isValidServerUrl(value)) {
            return value.trim();
        }
    }
    return window.location.origin;
}

(function () {
    var form = document.getElementById("forgot-password-form");
    var errorMessage = document.getElementById("error-message");
    var successMessage = document.getElementById("success-message");
    var submitBtn = document.getElementById("submit-btn");

    // This file is loaded on forgot-password.html, but it must survive being
    // evaluated anywhere: wiring listeners onto a missing element throws on a
    // null reference and aborts the whole script, turning a page mismatch or a
    // stripped form into a hard crash. Do nothing instead.
    if (!form || !errorMessage || !successMessage || !submitBtn) return;

    var emailField = document.getElementById("email");

    // A failed request only wrote to the banner: focus stayed on the
    // re-enabled submit button and the one field the user can correct --
    // the email address -- carried no invalid flag or link to that banner,
    // so assistive tech never identified it as the control to fix
    // (WCAG 3.3.1; reset-password and register.js already flag their failing
    // fields). Flag + link + focus it on failure, and drop both as soon as
    // the address is edited or a new attempt starts so the link cannot go
    // stale and point at an empty banner.
    function setEmailErrorLink() {
        if (!emailField || typeof emailField.setAttribute !== "function") return;
        emailField.setAttribute("aria-invalid", "true");
        var describedBy = (typeof emailField.getAttribute === "function"
            ? emailField.getAttribute("aria-describedby") || ""
            : "")
            .split(/\s+/)
            .filter(Boolean);
        if (describedBy.indexOf("error-message") === -1) {
            describedBy.push("error-message");
        }
        emailField.setAttribute("aria-describedby", describedBy.join(" "));
        if (typeof emailField.focus === "function") emailField.focus();
    }

    function clearEmailErrorLink() {
        if (!emailField || typeof emailField.removeAttribute !== "function") return false;
        var hadError = typeof emailField.getAttribute === "function"
            && emailField.getAttribute("aria-invalid") === "true";
        emailField.removeAttribute("aria-invalid");
        if (typeof emailField.getAttribute === "function"
            && typeof emailField.setAttribute === "function") {
            var kept = (emailField.getAttribute("aria-describedby") || "")
                .split(/\s+/)
                .filter(function (id) { return id && id !== "error-message"; });
            if (kept.length) emailField.setAttribute("aria-describedby", kept.join(" "));
            else emailField.removeAttribute("aria-describedby");
        }
        return hadError;
    }

    if (emailField && typeof emailField.addEventListener === "function") {
        emailField.addEventListener("input", function () {
            if (clearEmailErrorLink()) errorMessage.textContent = "";
        });
    }

    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        // Enter in a field fires submit even while the button is disabled, so
        // the disabled flag alone is not a re-entry fence.
        if (submitBtn.disabled) return;
        errorMessage.textContent = "";
        successMessage.textContent = "";
        clearEmailErrorLink();

        var email = emailField ? emailField.value : "";
        var serverAddress = resolveServerAddress();

        // Keep the same button node and expose the in-flight state to assistive
        // tech; disabled plus a text swap is silent to screen readers.
        var originalLabel = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.setAttribute("aria-busy", "true");
        submitBtn.textContent = "Sending...";
        form.setAttribute("aria-busy", "true");

        try {
            if (window.PlexiAPI && !window.PlexiAPI.baseUrl) {
                window.PlexiAPI.init(serverAddress, null);
            }

            var apiUrl =
                serverAddress.replace(/\/$/, "") +
                "/api/v1/auth/password-reset/request";
            var response = await fetch(apiUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Plexichat-Request": "1",
                },
                credentials: "include",
                body: JSON.stringify({ email: email }),
            });

            // fetch() resolves for 4xx/5xx too. Reporting those as success
            // announced "check your email" and reset the form, silently
            // discarding the address the user needed to correct.
            if (!response.ok) {
                errorMessage.textContent =
                    "Could not send a reset token. Please try again later.";
                setEmailErrorLink();
                return;
            }

            // The API always returns success for privacy
            successMessage.textContent =
                "If an account exists with that email, a reset token has been sent.";
            form.reset();
        } catch {
            errorMessage.textContent =
                "An error occurred. Please try again later.";
            setEmailErrorLink();
        } finally {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
            submitBtn.textContent = originalLabel || "Send Reset Token";
            form.removeAttribute("aria-busy");
        }
    });
})();
