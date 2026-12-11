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

// Every candidate below feeds a credentialed fetch that carries the reset
// token. A tampered runtime config or a poisoned stored value must not turn it
// into an exfiltration channel, so apply the same validation config-bootstrap
// uses for PLEXICHAT_DEFAULT_SERVER to *all* sources (not just the config
// global): http(s) only, an explicit host, no embedded credentials, no control
// characters and no protocol-relative / backslash authority prefix.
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
    // to `https://evil.example/`. Reject any backslash so the reset token and
    // new password cannot be shipped to a look-alike off-origin host.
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
    // Token arrives ONLY via the URL fragment (#token=...): a fragment is
    // NEVER sent to the server, so it stays out of access logs, proxy logs,
    // and Referer headers. The legacy ?token= query variant is deliberately
    // NOT read — query strings hit the server on every request and leak into
    // browser history and "link copied" shares (M4). After reading, scrub the
    // location so the token does not persist in history state for the tab.
    var hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    var tokenParam = hashParams.get("token");
    var tokenField = document.getElementById("token");
    if (tokenParam && tokenField) {
        tokenField.value = tokenParam;
    }
    // Scrub the token from the visible URL and history even when the form (or
    // its token input) is absent. Tying the scrub to the input's existence
    // meant a stripped/partial DOM left a live token in the address bar and in
    // browser history; a query-only ?token= (already sent to the server) was
    // left behind too. Never keep a credential in the URL.
    var hasTokenInUrl = !!tokenParam
        || /(?:^|[?&])token=/.test(window.location.search || "");
    if (hasTokenInUrl && window.history && typeof window.history.replaceState === "function") {
        var cleanedUrl = window.location.origin + window.location.pathname;
        window.history.replaceState(null, "", cleanedUrl);
    }

    var form = document.getElementById("reset-password-form");
    var errorMessage = document.getElementById("error-message");
    var submitBtn = document.getElementById("submit-btn");

    // This file is loaded on reset-password.html, but it must survive being
    // evaluated anywhere: wiring listeners onto a missing element throws on a
    // null reference and aborts the whole script. Do nothing instead.
    if (!form || !errorMessage || !submitBtn || !tokenField) return;

    var passwordField = document.getElementById("password");
    var confirmField = document.getElementById("confirm-password");

    // Server failures only wrote to the banner: focus stayed on the
    // re-enabled submit button and no field was identified as the one to
    // fix, unlike the mismatch path below (WCAG 3.3.1; forgot-password now
    // flags its email field the same way). The route's errors are
    // attributable: its only 401 is an invalid/expired token, a 400 naming
    // the token is a malformed one, and its only other 400 is a weak
    // password -- so flag that field, link it to the banner and focus it.
    // A 500 or a network failure cannot be attributed, so it stays
    // banner-only rather than marking a field that may be correct.
    function flagFieldForServerError(field) {
        if (!field || typeof field.setAttribute !== "function") return;
        field.setAttribute("aria-invalid", "true");
        var describedBy = (typeof field.getAttribute === "function"
            ? field.getAttribute("aria-describedby") || ""
            : "")
            .split(/\s+/)
            .filter(Boolean);
        if (describedBy.indexOf("error-message") === -1) {
            describedBy.push("error-message");
        }
        field.setAttribute("aria-describedby", describedBy.join(" "));
        if (typeof field.focus === "function") field.focus();
    }

    function clearFieldForServerError(field) {
        if (!field || typeof field.getAttribute !== "function"
            || field.getAttribute("aria-invalid") !== "true") return false;
        field.removeAttribute("aria-invalid");
        var kept = (field.getAttribute("aria-describedby") || "")
            .split(/\s+/)
            .filter(function (id) { return id && id !== "error-message"; });
        if (kept.length) field.setAttribute("aria-describedby", kept.join(" "));
        else field.removeAttribute("aria-describedby");
        return true;
    }

    // Editing the flagged field drops the stale flag/link/banner at once,
    // instead of leaving assistive tech pointing at a corrected value.
    if (tokenField && typeof tokenField.addEventListener === "function") {
        tokenField.addEventListener("input", function () {
            if (clearFieldForServerError(tokenField)) errorMessage.textContent = "";
        });
    }
    if (passwordField && typeof passwordField.addEventListener === "function") {
        passwordField.addEventListener("input", function () {
            if (clearFieldForServerError(passwordField)) errorMessage.textContent = "";
        });
    }

    // A mismatch flags the confirm field invalid and ties it to the assertive
    // #error-message. Once either half of the pair is edited that state is
    // stale: keeping aria-invalid and the error link makes a screen reader
    // keep re-announcing a mismatch that may already be fixed. Drop it on the
    // first correction, as login.js and register.js do for their fields.
    function clearMismatchFeedback() {
        if (!confirmField || confirmField.getAttribute("aria-invalid") !== "true") return;
        confirmField.removeAttribute("aria-invalid");
        var ids = (confirmField.getAttribute("aria-describedby") || "")
            .split(/\s+/)
            .filter(function (id) { return id && id !== "error-message"; });
        if (ids.length) confirmField.setAttribute("aria-describedby", ids.join(" "));
        else confirmField.removeAttribute("aria-describedby");
        if (errorMessage.textContent === "Passwords do not match.") {
            errorMessage.textContent = "";
        }
    }
    if (passwordField && typeof passwordField.addEventListener === "function") {
        passwordField.addEventListener("input", clearMismatchFeedback);
    }
    if (confirmField && typeof confirmField.addEventListener === "function") {
        confirmField.addEventListener("input", clearMismatchFeedback);
    }

    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        // Enter in a field fires submit even while the button is disabled, so
        // the disabled flag alone is not a re-entry fence (the forgot-password
        // and register pages guard the same case). Without this check a second
        // submit during the in-flight request sent a duplicate reset POST,
        // whose error could paint over a reset that was succeeding.
        if (submitBtn.disabled) return;
        errorMessage.textContent = "";

        // A mismatch is reported against this field, so start each attempt
        // from a clean state and keep it clean when the values do agree.
        // Drop any server-error flag from a previous attempt the same way,
        // so its link cannot survive into (or past) this attempt.
        clearFieldForServerError(tokenField);
        clearFieldForServerError(passwordField);
        if (confirmField) {
            confirmField.removeAttribute("aria-invalid");
            var priorDescribedBy = (confirmField.getAttribute("aria-describedby") || "")
                .split(/\s+/)
                .filter(function (id) { return id && id !== "error-message"; });
            if (priorDescribedBy.length) {
                confirmField.setAttribute("aria-describedby", priorDescribedBy.join(" "));
            } else {
                confirmField.removeAttribute("aria-describedby");
            }
        }

        var token = document.getElementById("token").value;
        var password = document.getElementById("password").value;
        var confirmPassword =
            document.getElementById("confirm-password").value;
        var serverAddress = resolveServerAddress();

        if (password !== confirmPassword) {
            errorMessage.textContent = "Passwords do not match.";
            // WCAG 3.3.1: a message alone leaves a keyboard/screen-reader user
            // on the submit button with no idea which control to fix. Mark the
            // offending field, tie it to the (assertive) message and move focus
            // there so the failure is both identified and announced.
            if (confirmField) {
                confirmField.setAttribute("aria-invalid", "true");
                var describedBy = (confirmField.getAttribute("aria-describedby") || "")
                    .split(/\s+/)
                    .filter(Boolean);
                if (describedBy.indexOf("error-message") === -1) {
                    describedBy.push("error-message");
                }
                confirmField.setAttribute("aria-describedby", describedBy.join(" "));
                confirmField.focus();
            }
            return;
        }

        // Disabled + a label swap is silent to assistive tech. Mirror the
        // forgot-password page and expose the in-flight state on both the
        // button and the form so screen readers can tell work is underway.
        submitBtn.disabled = true;
        submitBtn.setAttribute("aria-busy", "true");
        submitBtn.textContent = "Resetting...";
        form.setAttribute("aria-busy", "true");

        try {
            var apiUrl =
                serverAddress.replace(/\/$/, "") +
                "/api/v1/auth/password-reset/confirm";
            var response = await fetch(apiUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Plexichat-Request": "1",
                },
                credentials: "include",
                body: JSON.stringify({
                    token: token,
                    new_password: password,
                }),
            });
            var result = await response.json();

            if (result.error) {
                errorMessage.textContent = result.error.message;
                var serverMessage = result.error.message || "";
                if (response.status === 401 || /token/i.test(serverMessage)) {
                    flagFieldForServerError(tokenField);
                } else if (response.status === 400) {
                    flagFieldForServerError(passwordField);
                }
            } else {
                alert(
                    "Password has been successfully reset. You can now sign in.",
                );
                window.location.href = "/index.html";
            }
        } catch {
            errorMessage.textContent =
                "An error occurred. Please try again later.";
        } finally {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
            submitBtn.textContent = "Reset Password";
            form.removeAttribute("aria-busy");
        }
    });

    // Toggle password visibility
    document
        .querySelectorAll(".toggle-password")
        .forEach(function (btn) {
            btn.addEventListener("click", function () {
                var targetId = btn.dataset.target;
                var input = targetId ? document.getElementById(targetId) : null;
                if (!input) return;
                var eyeIcon = btn.querySelector(".eye-icon");
                var eyeOffIcon = btn.querySelector(".eye-off-icon");

                if (input.type === "password") {
                    input.type = "text";
                    if (eyeIcon) eyeIcon.classList.add("hidden");
                    if (eyeOffIcon) eyeOffIcon.classList.remove("hidden");
                    // Keep the accessible name describing the next action,
                    // as login.js/register.js do: without this the toggle
                    // kept announcing "Show password" while revealed.
                    btn.setAttribute("aria-label", "Hide password");
                    btn.setAttribute("aria-pressed", "true");
                } else {
                    input.type = "password";
                    if (eyeIcon) eyeIcon.classList.remove("hidden");
                    if (eyeOffIcon) eyeOffIcon.classList.add("hidden");
                    btn.setAttribute("aria-label", "Show password");
                    btn.setAttribute("aria-pressed", "false");
                }
                // Keep focus on the toggle, as login.js does: some browsers
                // drop focus to <body> when an input's type changes, leaving
                // keyboard users with a dead Space/Enter target. The icon
                // guards above matter the same way login.js/register.js
                // guard theirs: an unguarded deref after the type flip
                // aborted the handler before the aria-label updated, so the
                // accessible name desynced from the revealed state.
                if (typeof btn.focus === "function") btn.focus();
            });
        });
})();
