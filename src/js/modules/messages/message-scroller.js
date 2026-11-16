/**
 * Message Scroller Module
 * Handles scrolling, virtual scrolling, and ResizeObservers.
 */

window.MessageScroller = window.MessageScroller || (function() {
    return {
        VIRTUAL_SCROLL_ENABLED: true,
    VIRTUAL_SCROLL_BUFFER: 20,
    MESSAGE_HEIGHT_ESTIMATE: 80,

    scrollToBottom(force = false) {
        const list = document.getElementById("messages-list");
        const container = list?.closest(".messages-container") || list?.parentElement;
        if (!container) return;

        const doScroll = () => {
            container.scrollTop = container.scrollHeight;
        };

        requestAnimationFrame(doScroll);

        if (force) {
            if (container._scrollResizeObserver) {
                container._scrollResizeObserver.disconnect();
            }

            setTimeout(() => {
                if (container._scrollResizeObserver) {
                    container._scrollResizeObserver.disconnect();
                    container._scrollResizeObserver = null;
                }
            }, 5000);

            container._scrollResizeObserver = new ResizeObserver(() => {
                if (this.isNearBottom(container, 200)) {
                    doScroll();
                }
            });
            container._scrollResizeObserver.observe(list);
            setTimeout(doScroll, 100);
            setTimeout(doScroll, 500);
        }
    },

    isNearBottom(container, threshold = 150) {
        if (!container) return true;
        return (container.scrollHeight - container.scrollTop <= container.clientHeight + threshold);
    },

    setupScrollListener(list, loadOlderCallback) {
        const container = list?.closest(".messages-container") || list?.parentElement;
        if (!container || container._scrollListenerSetup) return;
        container._scrollListenerSetup = true;

        let lastAckTime = 0;
        let isLoadingOlder = false;
        let scrollFrame = 0;

        const handleScroll = async () => {
            // If a large channel is being window-rendered, swap the visible
            // slice before any layout reads below. updateFromList is a no-op
            // when the slice has not moved, so ordinary scroll frames are cheap.
            if (window.MessageVirtualList) {
                window.MessageVirtualList.updateFromList(list);
            }

            const nearBottom = this.isNearBottom(container, 150);
            
            // nearTop: scrolled near the top of the content
            // We use a small buffer like 100px
            const nearTop = container.scrollTop < 100;

            if (nearBottom) {
                document.getElementById("scroll-to-bottom-btn")?.classList.add("hidden");
                AppState.unreadBelowCount = 0;
                
                const channelId = AppState.currentChannel?.id;
                const messages = AppState.messages[channelId] || [];
                if (channelId && messages.length > 0) {
                    const lastMsg = messages[messages.length - 1];
                    const now = Date.now();
                    if (now - lastAckTime > 2000 && document.hasFocus()) {
                        PlexiAPI.acknowledgeMessages(channelId, lastMsg.id).catch(() => {});
                        lastAckTime = now;
                    }
                }
            } else {
                document.getElementById("scroll-to-bottom-btn")?.classList.remove("hidden");
            }

            if (nearTop && !isLoadingOlder && container.scrollHeight > container.clientHeight) {
                isLoadingOlder = true;
                // The reset has to be in `finally`. It used to sit after a bare
                // `await`, so any rejection from loadOlderCallback left the
                // latch stuck true for the lifetime of the container and
                // pagination silently stopped working after a single failed
                // page fetch -- with nothing in the console, because the scroll
                // handler's own rejection was unobserved.
                try {
                    await loadOlderCallback(container);
                } catch (err) {
                    console.error("Failed to load older messages:", err);
                } finally {
                    // Longer debounce to prevent multiple triggers
                    setTimeout(() => { isLoadingOlder = false; }, 2000);
                }
            }
        };

        // Coalesce bursts of scroll events into one handler run per frame.
        // Scroll fires far faster than the paint rate, and each run reads
        // layout (isNearBottom) and can issue an acknowledge request.
        container.addEventListener("scroll", () => {
            if (scrollFrame) return;
            scrollFrame = requestAnimationFrame(() => {
                scrollFrame = 0;
                void handleScroll();
            });
        });
    }
};
})();
