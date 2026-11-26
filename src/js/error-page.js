(function () {
    // Read error details from URL params if present (e.g. ?code=404&message=Not+Found)
    var params = new URLSearchParams(window.location.search);
    var code = params.get("code");
    var message = params.get("message");

    if (code) {
        document.getElementById("error-code").textContent = code;
        document.title = "Error " + code + " - Plexichat";
    }
    if (message) {
        document.getElementById("error-title").textContent =
            message;
    }

    // Provide context-specific descriptions for common codes
    var descEl = document.getElementById("error-description");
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
