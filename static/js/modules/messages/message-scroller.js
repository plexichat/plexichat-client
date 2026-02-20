/**
 * Message Scroller Module
 * Handles scrolling, virtual scrolling, and ResizeObservers.
 */

var MessageScroller = window.MessageScroller || {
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

        container.addEventListener("scroll", async () => {
            const nearBottom = this.isNearBottom(container, 50);
            const nearTop = container.scrollTop < 800;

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

            if (nearTop && !isLoadingOlder) {
                isLoadingOlder = true;
                await loadOlderCallback(container);
                setTimeout(() => { isLoadingOlder = false; }, 1000);
            }
        });
    }
};
window.MessageScroller = MessageScroller;
