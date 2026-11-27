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

    /**
     * The hamburger trigger sits outside the settings sidebar in DOM order, so
     * opening the drawer left focus on the button and keyboard users had to Tab
     * the whole settings page before reaching the nav links or any dismiss
     * control. Focus the sidebar's first visible control on every open path,
     * falling back to the sidebar itself (already a tabindex=0 scroll region).
     */
    function focusSidebarOnOpen(panel) {
        if (!panel) return;
        var selector = [
            'a[href]',
            'button:not([disabled])',
            'input:not([disabled])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            '[tabindex]:not([tabindex="-1"])',
        ].join(', ');
        var first = Array.from(panel.querySelectorAll(selector)).find(function (el) {
            return !el.hasAttribute('hidden')
                && !el.classList.contains('hidden')
                && el.getAttribute('aria-hidden') !== 'true';
        });
        if (first && typeof first.focus === 'function') {
            first.focus();
            return;
        }
        if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
        if (typeof panel.focus === 'function') panel.focus();
    }

    function toggleSidebar() {
        var isOpen = sidebar.classList.contains("open");
        if (isOpen) {
            sidebar.classList.remove("open");
            overlay.classList.remove("active");
        } else {
            sidebar.classList.add("open");
            overlay.classList.add("active");
            // Move focus off the trigger into the freshly opened drawer so
            // keyboard users can reach the settings nav and dismiss it.
            focusSidebarOnOpen(sidebar);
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
