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

    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        errorMessage.textContent = "";
        successMessage.textContent = "";

        var email = document.getElementById("email").value;
        var serverAddress =
            (window.PLEXICHAT_CONFIG?.serverUrl || "").trim() ||
            localStorage.getItem("plexichat_server_url") ||
            localStorage.getItem("plexichat_server_address") ||
            window.PLEXICHAT_DEFAULT_SERVER ||
            window.location.origin;

        submitBtn.disabled = true;
        submitBtn.textContent = "Sending...";

        try {
            if (window.PlexiAPI && !window.PlexiAPI.baseUrl) {
                window.PlexiAPI.init(serverAddress, null);
            }

            var apiUrl =
                serverAddress.replace(/\/$/, "") +
                "/api/v1/auth/password-reset/request";
            await fetch(apiUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Plexichat-Request": "1",
                },
                credentials: "include",
                body: JSON.stringify({ email: email }),
            });

            // The API always returns success for privacy
            successMessage.textContent =
                "If an account exists with that email, a reset token has been sent.";
            form.reset();
        } catch {
            errorMessage.textContent =
                "An error occurred. Please try again later.";
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "Send Reset Token";
        }
    });
})();
