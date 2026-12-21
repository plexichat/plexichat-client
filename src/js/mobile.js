import { buildMobileServerGridMarkup } from './ui/mobile-server-markup.js';
import {
    handleHistoryPop,
    registerHistoryDismiss,
    unregisterHistoryDismiss,
} from './ui/history-dismiss.js';

/** True when the user asked the OS to minimise non-essential motion. */
function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Plexichat Mobile Theme Handler
 * Auto-detects mobile devices and applies mobile-specific layout.
 *
 * Key fixes:
 * - Virtual keyboard overlap: uses visualViewport API to detect keyboard
 *   and adjust layout so input stays visible above the keyboard
 * - Sidebar panels: full-screen overlays on mobile, not narrow desktop panels
 * - Scroll management: auto-scrolls to keep input in view
 * - Touch interactions: swipe gestures, long-press, safe-area handling
 */

var MobileManager = window.MobileManager || {
    isMobile: false,
    breakpoint: 1024,
    _keyboardVisible: false,
    _keyboardHeight: 0,
    _viewportListenersBound: false,
    _stateListenersBound: false,
    _resizeListenerBound: false,
    _escapeDismissBound: false,
    _historyDismissBound: false,
    _historyDismissReentrant: false,
    _sidebarOpener: null,

    /**
     * Initialize mobile detection and handlers
     */
    init() {
        this.checkMobile();
        this.setupResizeListener();
        this.setupMobileNavigation();
        this.setupMobileOverlay();
        this.setupTouchHandlers();
        this._setupEscapeDismiss();
        this._setupHistoryDismiss();
        this.setupKeyboardHandling();
        if (!this._stateListenersBound) {
            document.addEventListener('layoutModeChange', () => this.checkMobile());
            window.addEventListener('storage', (event) => {
                if (event.key === 'plexichat-layout-mode') {
                    this.checkMobile();
                }
            });
            this._stateListenersBound = true;
        }
        this.updateActiveNav();
    },

    shouldUseMobileLayout() {
        let forcedMobile = document.body?.dataset.layoutMode === 'mobile';
        if (!forcedMobile) {
            try {
                forcedMobile = localStorage.getItem('plexichat-layout-mode') === 'mobile';
            } catch {
                // Storage can be blocked (private mode, embedded webview).
                // Throwing here aborted init(), which left the keyboard and
                // overlay handlers unattached, so fall back to the viewport.
                forcedMobile = false;
            }
        }
        const touchViewport = window.innerWidth <= this.breakpoint ||
            ('ontouchstart' in window && window.innerWidth <= 1024);
        return forcedMobile || touchViewport;
    },

    checkMobile() {
        const wasMobile = this.isMobile;
        this.isMobile = this.shouldUseMobileLayout();
        document.body.classList.toggle('mobile-layout', this.isMobile);
        if (!this.isMobile) {
            this.closeAllSidebars();
            this._resetKeyboardAdjustments();
        }
        if (typeof setupSidebarToggle === 'function') {
            setupSidebarToggle();
        }
        this.updateActiveNav();

        if (wasMobile !== this.isMobile) {
            document.dispatchEvent(new CustomEvent('mobileStateChange', {
                detail: { isMobile: this.isMobile }
            }));
        }
    },

    /**
     * Setup resize listener for responsive behavior
     */
    setupResizeListener() {
        if (this._resizeListenerBound) return;
        this._resizeListenerBound = true;
        let resizeTimeout;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => this.checkMobile(), 100);
        });
    },

    // =====================================================================
    // KEYBOARD HANDLING
    // =====================================================================

    /**
     * Setup keyboard detection and layout adjustment using the visualViewport API.
     *
     * On mobile browsers, when the virtual keyboard opens:
     * - The visual viewport shrinks (window.visualViewport.height decreases)
     * - The layout viewport (window.innerHeight) may or may not change
     * - Elements positioned at the bottom get hidden behind the keyboard
     *
     * Strategy:
     * - Detect keyboard via visualViewport resize events
     * - When keyboard opens: shrink the app container to the visual viewport,
     *   hide the bottom nav, and scroll the input into view
     * - When keyboard closes: restore full-height layout
     */
    setupKeyboardHandling() {
        if (this._viewportListenersBound) return;
        this._viewportListenersBound = true;

        const vv = window.visualViewport;
        if (!vv) {
            // Fallback for browsers without visualViewport API
            this._setupFallbackKeyboardDetection();
            return;
        }

        // visualViewport resize/scroll fire far faster than paint. Each resize
        // run reads layout (vv.height + window.innerHeight) and writes several
        // element styles plus a deferred scroll; each scroll writes the window
        // scroll offset. Coalesce a burst into one run per animation frame.
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        let resizeFrame = 0;
        vv.addEventListener('resize', () => {
            if (!this.isMobile || resizeFrame) return;
            resizeFrame = scheduleFrame(() => {
                resizeFrame = 0;
                const currentHeight = vv.height;
                const fullHeight = window.innerHeight;
                const keyboardHeight = fullHeight - currentHeight;

                // Threshold to avoid false positives from URL bar hiding
                if (keyboardHeight > 80) {
                    this._keyboardVisible = true;
                    this._keyboardHeight = keyboardHeight;
                    this._applyKeyboardAdjustments(keyboardHeight);
                } else {
                    if (this._keyboardVisible) {
                        this._keyboardVisible = false;
                        this._keyboardHeight = 0;
                        this._resetKeyboardAdjustments();
                    }
                }
            });
        });

        let scrollFrame = 0;
        vv.addEventListener('scroll', () => {
            if (!this.isMobile || !this._keyboardVisible || scrollFrame) return;
            scrollFrame = scheduleFrame(() => {
                scrollFrame = 0;
                // Prevent the page from scrolling under the keyboard
                window.scrollTo(0, 0);
            });
        });

        // Also handle input focus/blur events for reliable keyboard detection
        this._setupInputFocusHandlers();
    },

    /**
     * Apply layout adjustments when the virtual keyboard is visible
     */
    _applyKeyboardAdjustments(keyboardHeight) {
        const container = document.querySelector('.app-container');
        const inputContainer = document.getElementById('message-input-container');
        const mobileNav = document.querySelector('.mobile-nav');

        // Set a CSS variable so other components can react
        document.documentElement.style.setProperty('--keyboard-height', keyboardHeight + 'px');
        document.body.classList.add('keyboard-visible');

        // Shrink the app container to the visual viewport height
        if (container) {
            const vv = window.visualViewport;
            if (vv) {
                container.style.height = vv.height + 'px';
            }
        }

        // Hide the bottom nav when keyboard is open to save space
        if (mobileNav) {
            mobileNav.style.transform = 'translateY(100%)';
            mobileNav.style.opacity = '0';
            mobileNav.style.pointerEvents = 'none';
            // The bar is painted off-screen and transparent but its native
            // <button> children stay in the tab order; pointer-events alone
            // does not stop keyboard focus. Mark the hidden container inert
            // so tabbing from the composer cannot land on invisible controls.
            // Guard the capability: a minimal/partial DOM (or a non-element
            // node) may not implement setAttribute, and throwing here would
            // abort the whole adjustment, including the input scroll below.
            if (typeof mobileNav.setAttribute === 'function') {
                mobileNav.setAttribute('inert', '');
            }
        }

        // Ensure the input area gets enough bottom padding so it sits
        // above the keyboard (the keyboard is already accounted for by
        // the container height change, but we add safe-area padding)
        if (inputContainer) {
            inputContainer.style.paddingBottom = 'var(--space-md)';
        }

        // Scroll the input into view after a short delay
        // (the keyboard animation takes ~300ms)
        requestAnimationFrame(() => {
            setTimeout(() => {
                if (inputContainer) {
                    // A CSS @media rule cannot override a JS scroll behavior
                    // option. Use an instant jump for reduced-motion users.
                    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
                    inputContainer.scrollIntoView({ block: 'end', behavior });
                }
                // Also scroll messages to bottom
                const messagesContainer = document.getElementById('messages-container');
                if (messagesContainer) {
                    messagesContainer.scrollTop = messagesContainer.scrollHeight;
                }
            }, 350);
        });
    },

    /**
     * Reset layout when the keyboard closes
     */
    _resetKeyboardAdjustments() {
        const container = document.querySelector('.app-container');
        const mobileNav = document.querySelector('.mobile-nav');
        const inputContainer = document.getElementById('message-input-container');

        document.documentElement.style.removeProperty('--keyboard-height');
        document.body.classList.remove('keyboard-visible');

        if (container) {
            container.style.height = '';
        }
        if (mobileNav) {
            mobileNav.style.transform = '';
            mobileNav.style.opacity = '';
            mobileNav.style.pointerEvents = '';
            if (typeof mobileNav.removeAttribute === 'function') {
                mobileNav.removeAttribute('inert');
            }
        }
        if (inputContainer) {
            inputContainer.style.paddingBottom = '';
        }

        // Scroll back to top (remove any offset from keyboard mode)
        window.scrollTo(0, 0);
    },

    /**
     * Setup focus/blur handlers on the message input
     */
    _setupInputFocusHandlers() {
        const messageInput = document.getElementById('message-input');
        if (!messageInput) return;

        messageInput.addEventListener('focus', () => {
            if (!this.isMobile) return;
            // Small delay to let the keyboard start opening
            setTimeout(() => {
                if (window.visualViewport) {
                    const vv = window.visualViewport;
                    const keyboardHeight = window.innerHeight - vv.height;
                    if (keyboardHeight > 80) {
                        this._keyboardVisible = true;
                        this._keyboardHeight = keyboardHeight;
                        this._applyKeyboardAdjustments(keyboardHeight);
                    }
                }
            }, 300);
        });

        // Also handle any textarea or contenteditable that might be in the app
        document.addEventListener('focusin', (e) => {
            if (!this.isMobile) return;
            const tag = e.target.tagName?.toLowerCase();
            const isEditable = tag === 'input' || tag === 'textarea' ||
                e.target.isContentEditable;
            if (!isEditable) return;

            // Don't close sidebars when focusing inputs inside sidebars
            const inSidebar = e.target.closest('.channel-sidebar, .members-sidebar, .server-sidebar');
            if (inSidebar) return;

            // Close sidebars when focusing the main input area
            // so the input isn't behind a sidebar overlay
            setTimeout(() => {
                if (this.isChannelSidebarOpen() || this.isMembersSidebarOpen()) {
                    this.closeAllSidebars();
                }
            }, 100);
        });
    },

    /**
     * Fallback keyboard detection for browsers without visualViewport
     */
    _setupFallbackKeyboardDetection() {
        let initialHeight = window.innerHeight;

        window.addEventListener('resize', () => {
            if (!this.isMobile) return;
            const currentHeight = window.innerHeight;
            const heightDiff = initialHeight - currentHeight;

            if (heightDiff > 80) {
                this._keyboardVisible = true;
                this._keyboardHeight = heightDiff;
                this._applyKeyboardAdjustments(heightDiff);
            } else {
                if (this._keyboardVisible) {
                    this._keyboardVisible = false;
                    this._keyboardHeight = 0;
                    this._resetKeyboardAdjustments();
                    // Self-correct: update baseline so we don't drift
                    // if the URL bar hides/shows between keyboard events
                    initialHeight = currentHeight;
                }
            }
        });
    },

    // =====================================================================
    // MOBILE NAVIGATION
    // =====================================================================

    /**
     * Setup mobile bottom navigation handlers
     */
    setupMobileNavigation() {
        const navContainer = document.querySelector('.mobile-nav-items');
        if (!navContainer) return;

        // Prevent double-binding
        if (navContainer.dataset.mobileNavBound) return;
        navContainer.dataset.mobileNavBound = 'true';

        navContainer.addEventListener('click', (e) => {
            const item = e.target.closest('.mobile-nav-item');
            if (!item) return;

            const id = item.id;
            this.setActiveNav(id);

            switch (id) {
                case 'nav-home':
                    this.closeAllSidebars();
                    if (typeof selectServer === 'function') {
                        window.selectServer('home');
                    }
                    break;
                case 'nav-servers':
                    this.showMobileServersSheet();
                    break;
                case 'nav-friends':
                    this.closeAllSidebars();
                    if (typeof selectServer === 'function') {
                        window.selectServer('home');
                    }
                    this.openChannelSidebar();
                    if (typeof loadFriendsList === 'function') {
                        loadFriendsList();
                    } else if (typeof renderFriendsList === 'function') {
                        window.renderFriendsList();
                    }
                    break;
                case 'nav-suite':
                    this.closeAllSidebars();
                    // Open the standalone suite so the rail and ribbon persist.
                    window.location.href = '/suite';
                    break;
                case 'nav-settings':
                    window.location.href = '/settings';
                    break;
            }
        });

        // Mobile menu button (hamburger in header)
        const menuBtn = document.getElementById('mobile-menu-btn');
        if (menuBtn && !menuBtn.dataset.mobileNavBound) {
            menuBtn.dataset.mobileNavBound = 'true';
            menuBtn.addEventListener('click', () => {
                this.toggleChannelSidebar();
            });
        }

        // Mobile members button in header
        const membersBtn = document.getElementById('mobile-members-btn');
        if (membersBtn && !membersBtn.dataset.mobileNavBound) {
            membersBtn.dataset.mobileNavBound = 'true';
            membersBtn.addEventListener('click', () => {
                this.toggleMembersSidebar();
            });
        }
    },

    // =====================================================================
    // OVERLAY
    // =====================================================================

    /**
     * Setup mobile overlay for closing sidebars
     */
    setupMobileOverlay() {
        let overlay = document.querySelector('.mobile-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.className = 'mobile-overlay';
            const appContainer = document.querySelector('.app-container');
            if (appContainer) {
                appContainer.appendChild(overlay);
            } else {
                document.body.appendChild(overlay);
            }
        }

        // Prevent double-binding
        if (overlay.dataset.overlayBound) return;
        overlay.dataset.overlayBound = 'true';

        overlay.addEventListener('click', () => {
            this.closeAllSidebars({ restoreFocus: true });
        });
    },

    /**
     * Escape dismisses the mobile sidebar overlays and the servers sheet.
     * Both open as near-full-screen panels with focus moved inside them,
     * and touch/mouse users already had swipe and backdrop-tap dismissal,
     * but a keyboard user who opened a panel had no Escape path at all:
     * the only routes out were hunting down the trigger button again or
     * activating a nav item. While a modal dialog is open it owns Escape
     * (ui/modal.js closes only its topmost modal), so yield to it instead
     * of closing the panel underneath on the same press.
     */
    _setupEscapeDismiss() {
        if (this._escapeDismissBound) return;
        this._escapeDismissBound = true;

        document.addEventListener('keydown', (e) => {
            if (!this.isMobile || e.key !== 'Escape') return;
            if (document.querySelector('.modal:not(.hidden)')) return;

            const sheet = document.getElementById('mobile-servers-sheet');
            if (sheet?.classList.contains('open')) {
                this.closeMobileServersSheet();
                return;
            }

            if (this.isChannelSidebarOpen() || this.isMembersSidebarOpen()
                || document.querySelector('.server-sidebar')?.classList.contains('open')) {
                this.closeAllSidebars({ restoreFocus: true });
            }
        });
    },

    /**
     * Browser / Android Back is the touch equivalent of Escape: it must close
     * an open mobile drawer or the servers sheet instead of navigating the
     * channel behind it. Each open overlay family owns one marker history
     * entry (ui/history-dismiss.js); the popstate listener here consumes it,
     * and the shell's channel-replay handler asks the same guard first.
     */
    _setupHistoryDismiss() {
        if (this._historyDismissBound) return;
        this._historyDismissBound = true;

        window.addEventListener('popstate', (e) => {
            handleHistoryPop(e);
        });
    },

    isServersSheetOpen() {
        return Boolean(
            document.getElementById('mobile-servers-sheet')?.classList.contains('open'),
        );
    },

    isAnySidebarOpen() {
        return Boolean(
            this.isChannelSidebarOpen()
            || this.isMembersSidebarOpen()
            || document.querySelector('.server-sidebar')?.classList.contains('open'),
        );
    },

    isAnyOverlayOpen() {
        return this.isAnySidebarOpen() || this.isServersSheetOpen();
    },

    /**
     * Mirror the overlay state into the history guard. Called after every
     * open/close path (including the swipe and selection-driven ones).
     */
    _syncHistoryDismiss() {
        if (this._historyDismissReentrant) return;
        if (!this.isAnyOverlayOpen()) {
            unregisterHistoryDismiss('mobile-overlay');
            return;
        }
        registerHistoryDismiss('mobile-overlay', () => {
            // The guard has already consumed the history entry; run the
            // normal close paths without letting them touch history again.
            this._historyDismissReentrant = true;
            try {
                this.closeMobileServersSheet();
                this.closeAllSidebars({ restoreFocus: true });
            } finally {
                this._historyDismissReentrant = false;
            }
        });
    },

    // =====================================================================
    // TOUCH HANDLERS
    // =====================================================================

    /**
     * Setup touch handlers for mobile interactions
     */
    setupTouchHandlers() {
        this._setupLongPress();
        this._setupTapToDismiss();
        this._setupSwipeGestures();
    },

    /**
     * Long press on messages to show actions.
     *
     * A press is one touch sequence, not one touchstart: a second finger turns
     * it into a pinch (and the browser may cancel the first sequence), and a
     * scroll or system gesture ends it with touchcancel. Only touchend/touchmove
     * were handled, so a cancelled or two-finger press still fired after 400ms
     * - the toolbar appeared and the phone buzzed while the user was pinching
     * or scrolling. Ignore multi-touch, cancel on touchcancel, and clear any
     * pending press before arming a new one so an overwritten timer cannot leak.
     */
    _setupLongPress() {
        let longPressTimer = null;
        let pressedMessage = null;
        const cancelLongPress = () => {
            if (longPressTimer !== null) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
            if (pressedMessage) {
                pressedMessage.classList.remove('pressing');
                pressedMessage = null;
            }
        };
        const messagesList = document.getElementById('messages-list');

        if (messagesList && !messagesList.dataset.longPressBound) {
            messagesList.dataset.longPressBound = 'true';

            messagesList.addEventListener('touchstart', (e) => {
                cancelLongPress();
                if (e.touches.length > 1) return;

                const message = e.target.closest('.message');
                if (!message || !this.isMobile) return;

                pressedMessage = message;
                message.classList.add('pressing');

                longPressTimer = setTimeout(() => {
                    longPressTimer = null;
                    // Remove show-actions from other messages
                    document.querySelectorAll('.message.show-actions').forEach(m => {
                        m.classList.remove('show-actions');
                    });
                    message.classList.remove('pressing');
                    pressedMessage = null;
                    message.classList.add('show-actions');

                    if (navigator.vibrate) {
                        navigator.vibrate(50);
                    }
                }, 400);
            });

            messagesList.addEventListener('touchend', cancelLongPress);
            messagesList.addEventListener('touchmove', cancelLongPress);
            messagesList.addEventListener('touchcancel', cancelLongPress);
        }
    },

    /**
     * Tap outside message to hide actions
     */
    _setupTapToDismiss() {
        if (document.documentElement.dataset.mobileTapDismissBound === 'true') return;
        document.documentElement.dataset.mobileTapDismissBound = 'true';
        document.addEventListener('touchstart', (e) => {
            if (!this.isMobile) return;
            if (!e.target.closest('.message') && !e.target.closest('.message-actions')) {
                document.querySelectorAll('.message.show-actions').forEach(m => {
                    m.classList.remove('show-actions');
                });
            }
        });
    },

    /**
     * Setup swipe gestures for opening/closing sidebars
     */
    _setupSwipeGestures() {
        if (document.documentElement.dataset.mobileSwipeBound === 'true') return;
        document.documentElement.dataset.mobileSwipeBound = 'true';
        let touchStartX = 0;
        let touchStartY = 0;
        let touchStartTime = 0;
        const swipeThreshold = 60;
        const edgeThreshold = 30;
        const maxSwipeTime = 300;

        document.addEventListener('touchstart', (e) => {
            if (!this.isMobile) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            touchStartTime = Date.now();
        }, { passive: true });

        document.addEventListener('touchend', (e) => {
            if (!this.isMobile) return;
            // Don't process swipes when keyboard is open
            if (this._keyboardVisible) return;

            const touchEndX = e.changedTouches[0].clientX;
            const touchEndY = e.changedTouches[0].clientY;
            const deltaX = touchEndX - touchStartX;
            const deltaY = touchEndY - touchStartY;
            const swipeTime = Date.now() - touchStartTime;

            // Only handle quick horizontal swipes
            if (Math.abs(deltaX) < swipeThreshold || Math.abs(deltaY) > Math.abs(deltaX) * 0.7) {
                return;
            }
            if (swipeTime > maxSwipeTime) {
                return;
            }

            // Don't handle swipes on modals, sheets, or overlays
            if (e.target.closest('.modal, .mobile-sheet, .emoji-picker')) {
                return;
            }

            // Swipe right from left edge - open channel sidebar
            if (deltaX > 0 && touchStartX < edgeThreshold && !this.isChannelSidebarOpen()) {
                this.openChannelSidebar();
            }

            // Swipe left from right edge - open members sidebar
            if (deltaX < 0 && touchStartX > window.innerWidth - edgeThreshold && !this.isMembersSidebarOpen()) {
                this.openMembersSidebar();
            }

            // Swipe left when channel sidebar is open - close it
            if (deltaX < -swipeThreshold && this.isChannelSidebarOpen()) {
                this.closeAllSidebars();
            }

            // Swipe right when members sidebar is open - close it
            if (deltaX > swipeThreshold && this.isMembersSidebarOpen()) {
                this.closeAllSidebars();
            }
        }, { passive: true });
    },

    // =====================================================================
    // SIDEBAR MANAGEMENT
    // =====================================================================

    /**
     * Toggle server sidebar (opens both server and channel sidebars)
     */
    toggleServerSidebar() {
        const serverSidebar = document.querySelector('.server-sidebar');
        const channelSidebar = document.querySelector('.channel-sidebar');
        const overlay = document.querySelector('.mobile-overlay');

        if (serverSidebar?.classList.contains('open')) {
            this.closeAllSidebars();
        } else {
            serverSidebar?.classList.add('open');
            channelSidebar?.classList.add('open');
            overlay?.classList.add('active');
        }
        this._syncHistoryDismiss();
    },

    /**
     * Toggle server sidebar only (without channel sidebar)
     */
    toggleServerSidebarOnly() {
        const serverSidebar = document.querySelector('.server-sidebar');
        const overlay = document.querySelector('.mobile-overlay');

        if (serverSidebar?.classList.contains('open')) {
            this.closeAllSidebars();
        } else {
            this.closeAllSidebars();
            serverSidebar?.classList.add('open');
            overlay?.classList.add('active');
        }
        this._syncHistoryDismiss();
    },

    /**
     * A mobile sidebar is a near-full-screen overlay opened by a click on the
     * hamburger / members button, which sits outside the overlay in DOM order.
     * Leaving focus on that trigger strands keyboard users: Tab walks the main
     * page instead of the panel, and the only dismiss path is an overlay click.
     * Focus the panel's first visible control on open, falling back to the
     * panel itself (made programmatically focusable) when it has none.
     */
    focusSidebarOnOpen(sidebar) {
        if (!sidebar) return;
        this.rememberSidebarOpener(sidebar);
        const selector = [
            'a[href]',
            'button:not([disabled])',
            'input:not([disabled])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            '[tabindex]:not([tabindex="-1"])',
        ].join(',');
        const first = Array.from(sidebar.querySelectorAll(selector)).find((el) => (
            !el.hasAttribute('hidden') &&
            !el.classList.contains('hidden') &&
            el.getAttribute('aria-hidden') !== 'true'
        ));
        if (first && typeof first.focus === 'function') {
            first.focus();
            return;
        }
        if (!sidebar.hasAttribute('tabindex')) sidebar.setAttribute('tabindex', '-1');
        sidebar.focus?.();
    },

    /**
     * Remember what had focus before a panel took it. Closed sidebars are only
     * translated off-screen (no display:none or inert), so a control left
     * focused inside one keeps receiving Tab presses while it is invisible.
     * Dismissal hands focus back to this element.
     */
    rememberSidebarOpener(sidebar) {
        const active = document.activeElement;
        const inPanel = active?.closest?.('.server-sidebar, .channel-sidebar, .members-sidebar');
        if (active && active !== document.body && !inPanel && typeof active.focus === 'function') {
            this._sidebarOpener = active;
            return;
        }
        // Opened by swipe or a re-render: fall back to the panel's trigger.
        this._sidebarOpener = sidebar?.classList.contains('members-sidebar')
            ? document.getElementById('mobile-members-btn')
            : document.getElementById('mobile-menu-btn');
    },

    /**
     * Return focus to the control that opened the dismissed panel, falling
     * back to the hamburger when that opener is gone (e.g. nav re-render).
     */
    restoreSidebarFocus() {
        const opener = this._sidebarOpener;
        this._sidebarOpener = null;
        const target = opener && opener.isConnected !== false
            ? opener
            : document.getElementById('mobile-menu-btn');
        if (target && typeof target.focus === 'function') target.focus();
    },

    /**
     * Toggle channel sidebar - on mobile this opens as a near-full-screen overlay
     */
    toggleChannelSidebar() {
        const channelSidebar = document.querySelector('.channel-sidebar');

        if (channelSidebar?.classList.contains('open')) {
            this.closeAllSidebars({ restoreFocus: true });
        } else {
            this.openChannelSidebar();
        }
    },

    /**
     * Open channel sidebar - on mobile this is a near-full-screen overlay
     */
    openChannelSidebar() {
        this.closeAllSidebars();

        const serverSidebar = document.querySelector('.server-sidebar');
        const channelSidebar = document.querySelector('.channel-sidebar');
        const overlay = document.querySelector('.mobile-overlay');

        serverSidebar?.classList.add('open');
        channelSidebar?.classList.add('open');
        overlay?.classList.add('active');
        document.body.classList.add('sidebar-open');
        this.setMembersButtonState(false);
        this.setMenuButtonState(true);
        this.focusSidebarOnOpen(channelSidebar);
        this._syncHistoryDismiss();
    },

    /**
     * Toggle members sidebar
     */
    toggleMembersSidebar() {
        const membersSidebar = document.querySelector('.members-sidebar');

        if (membersSidebar?.classList.contains('open')) {
            this.closeAllSidebars({ restoreFocus: true });
        } else {
            this.closeAllSidebars();
            membersSidebar?.classList.add('open');
            const overlay = document.querySelector('.mobile-overlay');
            overlay?.classList.add('active');
            document.body.classList.add('sidebar-open');
            this.setMembersButtonState(true);
            this.focusSidebarOnOpen(membersSidebar);
        }
        this._syncHistoryDismiss();
    },

    /**
     * Open members sidebar
     */
    openMembersSidebar() {
        const membersSidebar = document.querySelector('.members-sidebar');
        const overlay = document.querySelector('.mobile-overlay');

        this.closeAllSidebars();
        membersSidebar?.classList.add('open');
        overlay?.classList.add('active');
        document.body.classList.add('sidebar-open');
        this.setMembersButtonState(true);
        this.focusSidebarOnOpen(membersSidebar);
        this._syncHistoryDismiss();
    },

    setMembersButtonState(isOpen) {
        const btn = document.getElementById('mobile-members-btn');
        if (btn) {
            btn.classList.toggle('active', isOpen);
            btn.setAttribute('aria-expanded', String(Boolean(isOpen)));
        }
    },

    /**
     * The hamburger is a disclosure control for the channel sidebar too.
     * Mirror the panel state onto aria-expanded on every open/close path so
     * assistive tech can tell whether the navigation panel is visible.
     */
    setMenuButtonState(isOpen) {
        const btn = document.getElementById('mobile-menu-btn');
        if (btn) {
            btn.setAttribute('aria-expanded', String(Boolean(isOpen)));
        }
    },

    /**
     * Check if channel sidebar is open
     */
    isChannelSidebarOpen() {
        return document.querySelector('.channel-sidebar')?.classList.contains('open');
    },

    /**
     * Check if members sidebar is open
     */
    isMembersSidebarOpen() {
        return document.querySelector('.members-sidebar')?.classList.contains('open');
    },

    /**
     * Close all sidebars. Dismissal paths (Escape, overlay tap, re-tapping the
     * trigger) pass restoreFocus so focus does not stay in the off-screen
     * panel; selection-driven closes leave focus where the app puts it next.
     */
    closeAllSidebars({ restoreFocus = false } = {}) {
        document.querySelector('.server-sidebar')?.classList.remove('open');
        document.querySelector('.channel-sidebar')?.classList.remove('open');
        document.querySelector('.members-sidebar')?.classList.remove('open');
        document.querySelector('.mobile-overlay')?.classList.remove('active');
        document.body.classList.remove('sidebar-open');
        if (restoreFocus) this.restoreSidebarFocus();
        this.setMembersButtonState(false);
        this.setMenuButtonState(false);
        this._syncHistoryDismiss();
    },

    /**
     * Setup listeners to close sidebars when selecting items
     */
    setupSidebarCloseOnSelect() {
        // Close sidebars when clicking on a channel/DM item
        document.addEventListener('click', (e) => {
            if (!this.isMobile) return;

            const clickedItem = e.target.closest('.channel-item, .friend-item, .dm-item, .server-item[data-server-id]');
            if (clickedItem) {
                const isVoiceChannel = clickedItem.classList.contains('voice-channel');
                if (!isVoiceChannel) {
                    setTimeout(() => this.closeAllSidebars(), 150);
                }
            }
        });

        // Also close when navigating via bottom nav (except servers/friends)
        document.addEventListener('click', (e) => {
            if (!this.isMobile) return;
            const navItem = e.target.closest('.mobile-nav-item');
            if (navItem && navItem.id !== 'nav-servers' && navItem.id !== 'nav-friends') {
                this.closeAllSidebars();
            }
        });
    },

    // =====================================================================
    // MOBILE SERVERS SHEET
    // =====================================================================

    /**
     * Show mobile servers sheet with server grid and QR join option
     */
    showMobileServersSheet() {
        const existingSheet = document.getElementById('mobile-servers-sheet');
        if (existingSheet) {
            existingSheet.remove();
        }

        const sheet = document.createElement('div');
        sheet.id = 'mobile-servers-sheet';
        sheet.className = 'mobile-sheet';
        sheet.innerHTML = `
            <div class="mobile-sheet-overlay"></div>
            <div class="mobile-sheet-content">
                <div class="mobile-sheet-header">
                    <h3>Servers</h3>
                    <button class="mobile-sheet-close" aria-label="Close">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                    </button>
                </div>
                <div class="mobile-sheet-body">
                    <div class="mobile-servers-grid" id="mobile-servers-grid">
                    </div>
                    <div class="mobile-servers-actions">
                        <button class="mobile-server-action" id="mobile-create-server">
                            <div class="mobile-server-action-icon create">
                                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
                            </div>
                            <span>Create Server</span>
                        </button>
                        <button class="mobile-server-action" id="mobile-join-server">
                            <div class="mobile-server-action-icon join">
                                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M9.5 6.5v3h-3v-3h3M11 5H5v6h6V5zm-1.5 9.5v3h-3v-3h3M11 13H5v6h6v-6zm6.5-6.5v3h-3v-3h3M19 5h-6v6h6V5zm-6 8h1.5v1.5H13V13zm1.5 1.5H16V16h-1.5v-1.5zM16 13h1.5v1.5H16V13zm-3 3h1.5v1.5H13V16zm1.5 1.5H16V19h-1.5v-1.5zM16 16h1.5v1.5H16V16zm1.5-1.5H19V16h-1.5v-1.5zm0 3H19V19h-1.5v-1.5zM19 13h-1.5v1.5H19V13z"/></svg>
                            </div>
                            <span>Join via QR</span>
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(sheet);
        this.closeAllSidebars();
        this.setActiveNav('nav-servers');

        this.renderMobileServersGrid();

        sheet.querySelector('.mobile-sheet-overlay').addEventListener('click', () => this.closeMobileServersSheet());
        sheet.querySelector('.mobile-sheet-close').addEventListener('click', () => this.closeMobileServersSheet());

        // The sheet opens from a click on the Servers nav item, which leaves
        // focus on that trigger. The sheet is mounted at the end of <body>,
        // so a keyboard user would otherwise have to Tab past the whole page
        // to reach it. Land focus on the close control so the sheet is
        // immediately navigable and dismissible from the keyboard.
        sheet.querySelector('.mobile-sheet-close')?.focus?.();

        sheet.querySelector('#mobile-create-server').addEventListener('click', () => {
            this.closeMobileServersSheet();
            window.openModal('create-server-modal');
        });

        sheet.querySelector('#mobile-join-server').addEventListener('click', () => {
            this.closeMobileServersSheet();
            window.openModal('join-server-modal');
            const scanTab = document.querySelector('.server-join-tab[data-tab="scan"]');
            if (scanTab) scanTab.click();
        });

        requestAnimationFrame(() => {
            sheet.classList.add('open');
            this._syncHistoryDismiss();
        });
    },

    /**
     * Render servers in the mobile grid
     */
    renderMobileServersGrid() {
        const grid = document.getElementById('mobile-servers-grid');
        if (!grid || !AppState?.servers) return;

        if (AppState.servers.length === 0) {
            grid.innerHTML = `
                <div class="mobile-servers-empty">
                    <p>No servers yet</p>
                    <p class="hint">Create or join a server to get started</p>
                </div>
            `;
            return;
        }

        grid.innerHTML = buildMobileServerGridMarkup(AppState.servers, () =>
            getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
                || (window.PlexiTheme && window.PlexiTheme.getDefaultAccent && window.PlexiTheme.getDefaultAccent())
                || '#54a98c');

        // Load server icons asynchronously
        grid.querySelectorAll('.mobile-server-icon[data-server-id]').forEach(iconEl => {
            const serverId = iconEl.dataset.serverId;
            const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(serverId) : null;
            if (serverIconUrl) {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    iconEl.style.backgroundImage = `url(${serverIconUrl})`;
                    iconEl.style.backgroundSize = 'cover';
                    iconEl.style.backgroundPosition = 'center';
                    const initialEl = iconEl.querySelector('.server-initial');
                    if (initialEl) initialEl.style.display = 'none';
                };
                img.src = serverIconUrl;
            }
        });

        grid.querySelectorAll('.mobile-server-item').forEach(item => {
            item.addEventListener('click', () => {
                const serverId = item.dataset.serverId;
                this.closeMobileServersSheet();
                if (typeof selectServer === 'function') {
                    window.selectServer(serverId);
                }
            });
        });
    },

    /**
     * Close mobile servers sheet
     */
    closeMobileServersSheet() {
        const sheet = document.getElementById('mobile-servers-sheet');
        if (sheet) {
            sheet.classList.remove('open');
            this._syncHistoryDismiss();
            setTimeout(() => sheet.remove(), 300);
        }
    },

    setActiveNav(activeId = 'nav-home') {
        document.querySelectorAll('.mobile-nav-item').forEach(item => {
            const active = item.id === activeId;
            item.classList.toggle('active', active);
            if (active) item.setAttribute('aria-current', 'page');
            else item.removeAttribute('aria-current');
        });
    },

    updateActiveNav() {
        const currentServer = window.AppState?.currentServer;
        const currentChannel = window.AppState?.currentChannel;

        if (currentServer && currentServer !== 'home') {
            this.setActiveNav('nav-servers');
            return;
        }

        if (currentChannel && currentChannel.channel_type !== 'notes') {
            this.setActiveNav('nav-friends');
            return;
        }

        this.setActiveNav('nav-home');
    }
};

window.MobileManager = MobileManager;

// =====================================================================
// INITIALIZATION
// =====================================================================

document.addEventListener('DOMContentLoaded', () => {
    // Delay to ensure all other scripts have initialized
    setTimeout(() => {
        MobileManager.setupSidebarCloseOnSelect();
    }, 100);
});

document.addEventListener('DOMContentLoaded', () => {
    MobileManager.init();
});

window.addEventListener('load', () => {
    MobileManager.checkMobile();
});
