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
