/**
 * PlexiChat Mobile Theme Handler
 * Auto-detects mobile devices and applies mobile-specific layout
 */

const MobileManager = {
    isMobile: false,
    breakpoint: 768,
    
    /**
     * Initialize mobile detection and handlers
     */
    init() {
        this.checkMobile();
        this.setupResizeListener();
        this.setupMobileNavigation();
        this.setupMobileOverlay();
        this.setupTouchHandlers();
    },
    
    /**
     * Check if device is mobile based on screen width and touch capability
     */
    checkMobile() {
        const wasMobile = this.isMobile;
        
        // Check screen width and touch capability
        this.isMobile = window.innerWidth <= this.breakpoint || 
                        ('ontouchstart' in window && window.innerWidth <= 1024);
        
        // Apply or remove mobile class
        if (this.isMobile) {
            document.body.classList.add('mobile-layout');
        } else {
            document.body.classList.remove('mobile-layout');
            this.closeAllSidebars();
        }
        
        // Trigger event if mobile state changed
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
        let resizeTimeout;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => this.checkMobile(), 100);
        });
    },
    
    /**
     * Setup mobile bottom navigation handlers
     */
    setupMobileNavigation() {
        // Use event delegation for better performance and reliability
        const navContainer = document.querySelector('.mobile-nav-items');
        if (!navContainer) return;

        navContainer.addEventListener('click', (e) => {
            const item = e.target.closest('.mobile-nav-item');
            if (!item) return;
            
            // Allow navigation even if isMobile check fails (e.g. resized window)
            // provided the nav is visible (which it is only via CSS mobile-layout)
            
            const id = item.id;
            
            // Remove active from all
            document.querySelectorAll('.mobile-nav-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            
            // Handle navigation
            switch (id) {
                case 'nav-home':
                    this.closeAllSidebars();
                    // Navigate to home/DMs
                    if (typeof selectServer === 'function') {
                        selectServer('home');
                    }
                    break;
                case 'nav-servers':
                    // Only open server sidebar (not channel sidebar)
                    this.toggleServerSidebarOnly();
                    break;
                case 'nav-friends':
                    // Open channel sidebar to show friends/DMs list
                    this.closeAllSidebars();
                    // Navigate to home first to show friends list
                    if (typeof selectServer === 'function') {
                        selectServer('home');
                    }
                    // Open the channel sidebar to show DMs/friends
                    this.openChannelSidebar();
                    // Then load and render friends list
                    if (typeof loadFriendsList === 'function') {
                        loadFriendsList();
                    } else if (typeof renderFriendsList === 'function') {
                        renderFriendsList();
                    }
                    break;
                case 'nav-settings':
                    window.location.href = '/settings';
                    break;
            }
        });
        
        // Mobile menu button
        const menuBtn = document.getElementById('mobile-menu-btn');
        if (menuBtn) {
            menuBtn.addEventListener('click', () => {
                this.toggleChannelSidebar();
            });
        }
        
        // Mobile members button
        const membersBtn = document.getElementById('mobile-members-btn');
        if (membersBtn) {
            membersBtn.addEventListener('click', () => {
                this.toggleMembersSidebar();
            });
        }
    },
    
    /**
     * Setup mobile overlay for closing sidebars
     */
    setupMobileOverlay() {
        // Create overlay if it doesn't exist
        let overlay = document.querySelector('.mobile-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.className = 'mobile-overlay';
            document.querySelector('.app-container')?.appendChild(overlay);
        }
        
        overlay.addEventListener('click', () => {
            this.closeAllSidebars();
        });
    },
    
    /**
     * Setup touch handlers for mobile interactions
     */
    setupTouchHandlers() {
        // Long press on messages to show actions
        let longPressTimer;
        let pressedMessage = null;
        const messagesList = document.getElementById('messages-list');
        
        if (messagesList) {
            messagesList.addEventListener('touchstart', (e) => {
                const message = e.target.closest('.message');
                if (!message || !this.isMobile) return;
                
                pressedMessage = message;
                message.classList.add('pressing');
                
                longPressTimer = setTimeout(() => {
                    // Remove show-actions from other messages
                    document.querySelectorAll('.message.show-actions').forEach(m => {
                        m.classList.remove('show-actions');
                    });
                    message.classList.remove('pressing');
                    message.classList.add('show-actions');
                    
                    // Vibrate if supported
                    if (navigator.vibrate) {
                        navigator.vibrate(50);
                    }
                }, 400);
            });
            
            messagesList.addEventListener('touchend', () => {
                clearTimeout(longPressTimer);
                if (pressedMessage) {
                    pressedMessage.classList.remove('pressing');
                    pressedMessage = null;
                }
            });
            
            messagesList.addEventListener('touchmove', () => {
                clearTimeout(longPressTimer);
                if (pressedMessage) {
                    pressedMessage.classList.remove('pressing');
                    pressedMessage = null;
                }
            });
        }
        
        // Tap outside message to hide actions
        document.addEventListener('touchstart', (e) => {
            if (!this.isMobile) return;
            if (!e.target.closest('.message') && !e.target.closest('.message-actions')) {
                document.querySelectorAll('.message.show-actions').forEach(m => {
                    m.classList.remove('show-actions');
                });
            }
        });
        
        // Swipe gestures for sidebars
        this.setupSwipeGestures();
    },
    
    /**
     * Setup swipe gestures for opening/closing sidebars
     */
    setupSwipeGestures() {
        let touchStartX = 0;
        let touchStartY = 0;
        let touchStartTime = 0;
        const swipeThreshold = 60;
        const edgeThreshold = 40;
        const maxSwipeTime = 300; // ms
        
        document.addEventListener('touchstart', (e) => {
            if (!this.isMobile) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            touchStartTime = Date.now();
        }, { passive: true });
        
        document.addEventListener('touchend', (e) => {
            if (!this.isMobile) return;
            
            const touchEndX = e.changedTouches[0].clientX;
            const touchEndY = e.changedTouches[0].clientY;
            const deltaX = touchEndX - touchStartX;
            const deltaY = touchEndY - touchStartY;
            const swipeTime = Date.now() - touchStartTime;
            
            // Only handle quick horizontal swipes
            if (Math.abs(deltaX) < swipeThreshold || Math.abs(deltaY) > Math.abs(deltaX) * 0.7) {
                return;
            }
            
            // Ignore slow drags
            if (swipeTime > maxSwipeTime) {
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
            
            // Swipe left when sidebar is open - close it
            if (deltaX < -swipeThreshold && this.isChannelSidebarOpen()) {
                this.closeAllSidebars();
            }
            
            // Swipe right when members sidebar is open - close it
            if (deltaX > swipeThreshold && this.isMembersSidebarOpen()) {
                this.closeAllSidebars();
            }
        }, { passive: true });
    },
    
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
    },
    
    /**
     * Toggle channel sidebar
     */
    toggleChannelSidebar() {
        const serverSidebar = document.querySelector('.server-sidebar');
        const channelSidebar = document.querySelector('.channel-sidebar');
        const overlay = document.querySelector('.mobile-overlay');
        
        if (channelSidebar?.classList.contains('open')) {
            this.closeAllSidebars();
        } else {
            serverSidebar?.classList.add('open');
            channelSidebar?.classList.add('open');
            overlay?.classList.add('active');
        }
    },
    
    /**
     * Open channel sidebar
     */
    openChannelSidebar() {
        const serverSidebar = document.querySelector('.server-sidebar');
        const channelSidebar = document.querySelector('.channel-sidebar');
        const overlay = document.querySelector('.mobile-overlay');
        
        serverSidebar?.classList.add('open');
        channelSidebar?.classList.add('open');
        overlay?.classList.add('active');
        document.body.classList.add('sidebar-open');
    },
    
    /**
     * Toggle members sidebar
     */
    toggleMembersSidebar() {
        const membersSidebar = document.querySelector('.members-sidebar');
        const overlay = document.querySelector('.mobile-overlay');
        
        if (membersSidebar?.classList.contains('open')) {
            membersSidebar?.classList.remove('open');
            overlay?.classList.remove('active');
        } else {
            this.closeAllSidebars();
            membersSidebar?.classList.add('open');
            overlay?.classList.add('active');
        }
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
     * Close all sidebars
     */
    closeAllSidebars() {
        document.querySelector('.server-sidebar')?.classList.remove('open');
        document.querySelector('.channel-sidebar')?.classList.remove('open');
        document.querySelector('.members-sidebar')?.classList.remove('open');
        document.querySelector('.mobile-overlay')?.classList.remove('active');
        document.body.classList.remove('sidebar-open');
    },
    
    /**
     * Setup listeners to close sidebars when selecting items
     */
    setupSidebarCloseOnSelect() {
        // Close sidebars when clicking on a channel/DM item
        document.addEventListener('click', (e) => {
            if (!this.isMobile) return;
            
            // Close sidebars when clicking on channel items, friend items, or DM items
            const clickedItem = e.target.closest('.channel-item, .friend-item, .dm-item, .server-item[data-server]');
            if (clickedItem) {
                // Small delay to allow the click handler to process first
                setTimeout(() => this.closeAllSidebars(), 100);
            }
        });
    }
};

// Close sidebars when selecting items (called after init)
document.addEventListener('DOMContentLoaded', () => {
    // Delay to ensure MobileManager is initialized
    setTimeout(() => {
        MobileManager.setupSidebarCloseOnSelect();
    }, 100);
});

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    MobileManager.init();
});

// Also check on page load (for cached pages)
window.addEventListener('load', () => {
    MobileManager.checkMobile();
});
