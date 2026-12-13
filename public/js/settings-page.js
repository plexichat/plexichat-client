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

    // The menu button is a disclosure control for the settings sidebar. Keep
    // aria-expanded in sync with the panel's visibility on every open/close
    // path so assistive tech can announce the current state. (The src/ copy
    // carried this sync while this served copy did not, so the shipped
    // trigger announced nothing at all.)
    function syncExpanded() {
        if (!mobileMenuBtn) return;
        var isOpen = sidebar && sidebar.classList.contains("open");
        mobileMenuBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
    }

    // Browser Back dismissal (ui/history-dismiss.js): that module owns the
    // shared marker-history guard, but this classic script cannot import it.
    // The module publishes a window bridge on pages that load it (settings
    // does, via entry-settings -> mobile.js) before DOMContentLoaded fires;
    // without it the drawer keeps its previous Back behaviour unchanged.
    function historyDismiss() {
        if (typeof window === 'undefined' || !window) return null;
        var bridge = window.__pcxHistoryDismiss;
        if (!bridge || typeof bridge.register !== 'function'
            || typeof bridge.unregister !== 'function') return null;
        return bridge;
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

    /**
     * Close the drawer through one path so every dismissal (trigger re-tap,
     * overlay tap, Escape) keeps the same invariants. Opening moved focus
     * inside the panel, and the closed drawer is only translated off-screen,
     * so a dismissal that leaves focus where it was strands keyboard users on
     * an invisible control; hand it back to the trigger instead -- the same
     * restore the main mobile drawers do in mobile.js.
     */
    function closeSidebar() {
        if (!sidebar.classList.contains("open")) return;
        sidebar.classList.remove("open");
        overlay.classList.remove("active");
        syncExpanded();
        // Coming through the UI (trigger/overlay/Escape) removes the Back
        // guard's marker entry; coming through Back itself, the guard has
        // already cleared the registry, so this unregister is a no-op.
        var dismissGuard = historyDismiss();
        if (dismissGuard) dismissGuard.unregister("settings-sidebar");
        if (mobileMenuBtn && typeof mobileMenuBtn.focus === 'function') {
            mobileMenuBtn.focus();
        }
    }

    function toggleSidebar() {
        var isOpen = sidebar.classList.contains("open");
        if (isOpen) {
            closeSidebar();
        } else {
            sidebar.classList.add("open");
            overlay.classList.add("active");
            // Move focus off the trigger into the freshly opened drawer so
            // keyboard users can reach the settings nav and dismiss it.
            focusSidebarOnOpen(sidebar);
            // Arm the Back guard: one marker history entry backs this drawer,
            // so Back closes it (via closeSidebar) instead of replaying the
            // settings-section entry underneath navigation.js.
            var dismissGuard = historyDismiss();
            if (dismissGuard) dismissGuard.register("settings-sidebar", closeSidebar);
        }
        syncExpanded();
    }

    if (mobileMenuBtn) {
        syncExpanded(); // closed at rest
        mobileMenuBtn.addEventListener("click", toggleSidebar);
    }
    overlay.addEventListener("click", closeSidebar);

    // The drawer has no close control of its own and focus is moved inside
    // it on open, so without an Escape path a keyboard user could escape
    // only by tabbing back out to the trigger behind the overlay. Mirror
    // mobile.js: Escape closes the drawer, but yields while a modal dialog
    // is open because ui/modal.js owns Escape for its topmost modal.
    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        if (document.querySelector(".modal:not(.hidden)")) return;
        closeSidebar();
    });
});
