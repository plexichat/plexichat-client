// Mobile settings sidebar toggle. Every DOM lookup is null-safe: a minimized
// or in-flight settings document must not throw from this shipped script, and
// an overlay click must never dereference a missing sidebar.
document.addEventListener("DOMContentLoaded", function () {
    var mobileMenuBtn = document.getElementById(
        "settings-mobile-menu-btn",
    );
    var sidebar = document.querySelector(".settings-sidebar");

    // Without a sidebar there is nothing to toggle; bail out before mutating
    // the document so a stray page cannot leave a dangling overlay behind.
    if (!sidebar) return;

    var overlay = document.querySelector(".mobile-overlay");

    if (!overlay) {
        if (!document.body) return;
        overlay = document.createElement("div");
        overlay.className = "mobile-overlay";
        document.body.appendChild(overlay);
    }

    function toggleSidebar() {
        var isOpen = sidebar.classList.contains("open");
        if (isOpen) {
            sidebar.classList.remove("open");
            overlay.classList.remove("active");
        } else {
            sidebar.classList.add("open");
            overlay.classList.add("active");
        }
    }

    if (mobileMenuBtn) {
        mobileMenuBtn.addEventListener("click", toggleSidebar);
    }
    overlay.addEventListener("click", function () {
        sidebar.classList.remove("open");
        overlay.classList.remove("active");
    });
});
