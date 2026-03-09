/**
 * Plexichat Mobile Theme Handler
 * Auto-detects mobile devices and applies mobile-specific layout
 */

var MobileManager = window.MobileManager || {
    isMobile: false,
    breakpoint: 1024,
    
    /**
     * Initialize mobile detection and handlers
     */
    init() {
        this.checkMobile();
        this.setupResizeListener();
        this.setupMobileNavigation();
        this.setupMobileOverlay();
        this.setupTouchHandlers();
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
        const forcedMobile = document.body?.dataset.layoutMode === 'mobile' ||
            localStorage.getItem('plexichat-layout-mode') === 'mobile';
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
        }
        if (typeof setupSidebarToggle === 'function') {
            setupSidebarToggle();
        }
        this.updateActiveNav();
        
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
            
            this.setActiveNav(id);
            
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
                    // Show mobile servers sheet
                    this.showMobileServersSheet();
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
            document.body.classList.add('sidebar-open');
            this.setMembersButtonState(false);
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
            document.body.classList.remove('sidebar-open');
            this.setMembersButtonState(false);
        } else {
            this.closeAllSidebars();
            membersSidebar?.classList.add('open');
            overlay?.classList.add('active');
            document.body.classList.add('sidebar-open');
            this.setMembersButtonState(true);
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
        document.body.classList.add('sidebar-open');
        this.setMembersButtonState(true);
    },

    setMembersButtonState(isOpen) {
        document.getElementById('mobile-members-btn')?.classList.toggle('active', isOpen);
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
        this.setMembersButtonState(false);
    },
    
    /**
     * Setup listeners to close sidebars when selecting items
     */
    setupSidebarCloseOnSelect() {
        // Close sidebars when clicking on a channel/DM item
        document.addEventListener('click', (e) => {
            if (!this.isMobile) return;
            
            // Close sidebars when clicking on channel items, friend items, DM items, or server items
            const clickedItem = e.target.closest('.channel-item, .friend-item, .dm-item, .server-item[data-server-id]');
            if (clickedItem) {
                // Don't close for voice channels - they don't navigate away
                const isVoiceChannel = clickedItem.classList.contains('voice-channel');
                if (!isVoiceChannel) {
                    // Small delay to allow the click handler to process first
                    setTimeout(() => this.closeAllSidebars(), 150);
                }
            }
        });
        
        // Also close when navigating via bottom nav (except servers which opens sheet)
        document.addEventListener('click', (e) => {
            if (!this.isMobile) return;
            const navItem = e.target.closest('.mobile-nav-item');
            if (navItem && navItem.id !== 'nav-servers' && navItem.id !== 'nav-friends') {
                this.closeAllSidebars();
            }
        });
    },
    
    /**
     * Show mobile servers sheet with server grid and QR join option
     */
    showMobileServersSheet() {
        // Remove existing sheet if any
        const existingSheet = document.getElementById('mobile-servers-sheet');
        if (existingSheet) {
            existingSheet.remove();
        }
        
        // Create the sheet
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
                        <!-- Servers will be rendered here -->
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
        
        // Render servers
        this.renderMobileServersGrid();
        
        // Setup event listeners
        sheet.querySelector('.mobile-sheet-overlay').addEventListener('click', () => this.closeMobileServersSheet());
        sheet.querySelector('.mobile-sheet-close').addEventListener('click', () => this.closeMobileServersSheet());
        
        sheet.querySelector('#mobile-create-server').addEventListener('click', () => {
            this.closeMobileServersSheet();
            openModal('create-server-modal');
        });
        
        sheet.querySelector('#mobile-join-server').addEventListener('click', () => {
            this.closeMobileServersSheet();
            openModal('join-server-modal');
            // Switch to QR tab
            const scanTab = document.querySelector('.server-join-tab[data-tab="scan"]');
            if (scanTab) scanTab.click();
        });
        
        // Animate in
        requestAnimationFrame(() => {
            sheet.classList.add('open');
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
        
        grid.innerHTML = AppState.servers.map(server => {
            // Use getServerIconUrl to construct proper URL from server ID
            const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(server.id) : null;
            const initial = server.name ? server.name.charAt(0).toUpperCase() : '?';
            const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4ade80';
            const bgColor = typeof getAvatarColor === 'function' ? getAvatarColor(server.id) : accent;
            const safeServerName = escapeHtml(server.name || '');
            
            return `
                <button class="mobile-server-item" data-server-id="${server.id}" title="${safeServerName}">
                    <div class="mobile-server-icon" data-server-id="${server.id}" style="background: ${bgColor};">
                        <span class="server-initial">${initial}</span>
                    </div>
                    <span class="mobile-server-name">${safeServerName}</span>
                </button>
            `;
        }).join('');
        
        // Load server icons asynchronously
        grid.querySelectorAll('.mobile-server-icon[data-server-id]').forEach(iconEl => {
            const serverId = iconEl.dataset.serverId;
            const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(serverId) : null;
            if (serverIconUrl) {
                const img = new Image();
                // Enable CORS to prevent OpaqueResponseBlocking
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
        
        // Add click handlers
        grid.querySelectorAll('.mobile-server-item').forEach(item => {
            item.addEventListener('click', () => {
                const serverId = item.dataset.serverId;
                this.closeMobileServersSheet();
                if (typeof selectServer === 'function') {
                    selectServer(serverId);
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
            setTimeout(() => sheet.remove(), 300);
        }
    },

    setActiveNav(activeId = 'nav-home') {
        document.querySelectorAll('.mobile-nav-item').forEach(item => {
            item.classList.toggle('active', item.id === activeId);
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
