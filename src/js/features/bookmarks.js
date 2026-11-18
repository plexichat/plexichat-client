import { formatTimestamp } from './utils.js';
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';

// Bookmark ids, labels and message bodies come from the API and are
// interpolated into the innerHTML template below. Escape with the statically
// imported helpers, not the mutable `window.escapeHtml` / `window.escapeAttribute`
// bridges: those can be clobbered (DOM clobbering or another script) with
// identity functions, which would let a stored bookmark inject markup.

export async function showBookmarksModal(conversationId = null) {
    const result = await PlexiAPI.listBookmarks(conversationId);
    if (result.error) {
        window.showToast('Failed to load bookmarks: ' + result.error.message, 'error');
        return;
    }

    const bookmarks = result.bookmarks || result || [];
    let modal = document.getElementById('bookmarks-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'bookmarks-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large" role="dialog" aria-modal="true">
                <div class="modal-header">
                    <h2><i class="ph ph-bookmark"></i> Bookmarks</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div id="bookmarks-list" class="feature-list" aria-live="polite"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
    }

    const list = modal.querySelector('#bookmarks-list');
    if (bookmarks.length === 0) {
        list.innerHTML = '<div class="feature-empty">No bookmarks yet. Right-click a message to bookmark it.</div>';
    } else {
        list.innerHTML = bookmarks.map(bm => `
            <div class="feature-list-item" data-bookmark-id="${escapeAttribute(bm.id)}" data-bookmark-msg-id="${escapeAttribute(bm.message_id)}" data-bookmark-conv-id="${escapeAttribute(bm.conversation_id)}">
                <div class="feature-item-icon"><i class="ph ph-bookmark"></i></div>
                <div class="feature-item-content">
                    <div class="feature-item-title">${escapeHtml(bm.label || (bm.message_content || '').substring(0, 80) || 'Bookmarked message')}</div>
                    <div class="feature-item-preview">${escapeHtml((bm.message_content || '').substring(0, 120))}</div>
                    <div class="feature-item-meta">${formatTimestamp(bm.created_at)}</div>
                </div>
                <button class="icon-btn feature-item-remove" data-bookmark-msg-id="${escapeAttribute(bm.message_id)}" title="Remove bookmark" aria-label="Remove bookmark">&times;</button>
            </div>
        `).join('');

        list.querySelectorAll('.feature-item-remove').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const msgId = btn.dataset.bookmarkMsgId;
                const res = await PlexiAPI.removeBookmark(msgId);
                if (!res.error) {
                    btn.closest('.feature-list-item').remove();
                    window.showToast('Bookmark removed', 'success');
                } else {
                    window.showToast('Failed to remove bookmark', 'error');
                }
            });
        });

        list.querySelectorAll('.feature-list-item[data-bookmark-id]').forEach(row => {
            row.addEventListener('click', async (e) => {
                if (e.target.closest('.feature-item-remove')) return;
                const msgId = row.dataset.bookmarkMsgId;
                const convId = row.dataset.bookmarkConvId;
                if (!msgId) return;
                modal.classList.add('hidden');
                const currentChannelId = AppState.currentChannel?.id;
                if (convId && String(convId) !== String(currentChannelId)) {
                    try {
                        // window.selectChannel is the wrapper PlexiFeatures
                        // installs; the bare global is the module's own export.
                        // The fallback branch used to *guard* the bare global
                        // and then *call* window.selectChannel anyway, so
                        // whenever window had no selectChannel the click threw
                        // a TypeError, the catch logged it, and the bookmark's
                        // channel was never switched to before scrolling.
                        if (typeof window.selectChannel === 'function') {
                            await window.selectChannel(convId);
                        } else if (typeof selectChannel === 'function') {
                            await selectChannel(convId);
                        }
                    } catch (err) {
                        console.warn('Failed to switch channel for bookmark:', err);
                    }
                }
                if (typeof window.scrollToMessage === 'function') {
                    window.scrollToMessage(msgId);
                }
            });
        });
    }

    modal.classList.remove('hidden');
}

export async function addBookmarkFromMessage(message) {
    const label = prompt('Bookmark label (optional):') || null;
    const channelId = AppState.currentChannel?.id;
    if (!channelId) return;

    const result = await PlexiAPI.addBookmark(message.id, channelId, label);
    if (result.error) {
        window.showToast('Failed to bookmark: ' + result.error.message, 'error');
    } else {
        window.showToast('Message bookmarked!', 'success');
    }
}