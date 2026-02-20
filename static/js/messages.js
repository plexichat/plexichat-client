/**
 * Plexichat Message Handling
 * Bridge for functional modules to legacy global scripts.
 */

(function() {
    const state = window.MessageState;
    const ui = window.MessageUI;
    const scroller = window.MessageScroller;

    if (!state || !ui || !scroller) {
        console.warn("Message modules not fully loaded during bridge initialization");
        return;
    }

    // Legacy property bridges
    window.messagesFetchedAt = state.messagesFetchedAt;
    window.MESSAGES_CACHE_TTL_MS = state.MESSAGES_CACHE_TTL_MS;

    // Message State Bridge
    window.getAuthorPresence = (authorId) => state.getAuthorPresence(authorId);
    window.setMessagesCacheTTL = (ttlMs) => state.setCacheTTL(ttlMs);
    
    // UI Bridge
    window.renderMessage = (message, options) => ui.renderMessage(message, options);
    window.updateMessage = (messageId, data) => ui.updateMessage(messageId, data);
})();
