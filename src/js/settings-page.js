// Mobile settings sidebar toggle
document.addEventListener("DOMContentLoaded", function () {
    var mobileMenuBtn = document.getElementById(
        "settings-mobile-menu-btn",
    );
    var sidebar = document.querySelector(".settings-sidebar");
    var overlay = document.querySelector(".mobile-overlay");

    if (!overlay) {
        overlay = document.createElement("div");
        overlay.className = "mobile-overlay";
        document.body.appendChild(overlay);
    }

    // The menu button is a disclosure control for the settings sidebar. Keep
    // aria-expanded in sync with the panel's visibility on every open/close
    // path so assistive tech can announce the current state.
    function syncExpanded() {
        if (!mobileMenuBtn) return;
        var isOpen = sidebar && sidebar.classList.contains("open");
        mobileMenuBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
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
        syncExpanded();
    }

    if (mobileMenuBtn) {
        syncExpanded(); // closed at rest
        mobileMenuBtn.addEventListener("click", toggleSidebar);
    }
    overlay.addEventListener("click", function () {
        sidebar.classList.remove("open");
        overlay.classList.remove("active");
        syncExpanded();
    });
});
