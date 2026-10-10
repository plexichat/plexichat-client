(function () {
    // Pre-fill token from URL query param if present
    var params = new URLSearchParams(window.location.search);
    var tokenParam = params.get("token");
    if (tokenParam) {
        document.getElementById("token").value = tokenParam;
    }

    var form = document.getElementById("reset-password-form");
    var errorMessage = document.getElementById("error-message");
    var submitBtn = document.getElementById("submit-btn");

    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        errorMessage.textContent = "";

        var token = document.getElementById("token").value;
        var password = document.getElementById("password").value;
        var confirmPassword =
            document.getElementById("confirm-password").value;
        var serverAddress =
            (window.PLEXICHAT_CONFIG?.serverUrl || "").trim() ||
            localStorage.getItem("plexichat_server_url") ||
            localStorage.getItem("plexichat_server_address") ||
            window.PLEXICHAT_DEFAULT_SERVER ||
            window.location.origin;

        if (password !== confirmPassword) {
            errorMessage.textContent = "Passwords do not match.";
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = "Resetting...";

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
            } else {
                alert(
                    "Password has been successfully reset. You can now sign in.",
                );
                window.location.href = "/index.html";
            }
        } catch (err) {
            console.warn("Password reset failed:", err);
            errorMessage.textContent =
                "An error occurred. Please try again later.";
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "Reset Password";
        }
    });

    // Toggle password visibility
    document
        .querySelectorAll(".toggle-password")
        .forEach(function (btn) {
            btn.addEventListener("click", function () {
                var targetId = btn.dataset.target;
                var input = document.getElementById(targetId);
                var eyeIcon = btn.querySelector(".eye-icon");
                var eyeOffIcon = btn.querySelector(".eye-off-icon");

                if (input.type === "password") {
                    input.type = "text";
                    eyeIcon.classList.add("hidden");
                    eyeOffIcon.classList.remove("hidden");
                } else {
                    input.type = "password";
                    eyeIcon.classList.remove("hidden");
                    eyeOffIcon.classList.add("hidden");
                }
            });
        });
})();
