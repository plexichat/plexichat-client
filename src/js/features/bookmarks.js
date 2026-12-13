import { formatTimestamp } from './utils.js';
import { openModal, closeModal } from '../ui/modal.js';
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';
// Windowed rendering for the server-controlled bookmark list. A channel can
// accumulate an arbitrary number of bookmarks; mounting one row (and two
// listeners) per entry made opening the panel a DOM/CPU DoS. Exposes
// window.BoundedList, which caps mounted rows regardless of list length.
import '../ui/bounded-list.js';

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
            <div class="modal-content modal-large modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="bookmarks-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="bookmarks-modal-title"><i class="ph ph-bookmark"></i> Bookmarks</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div id="bookmarks-list" class="feature-list" aria-live="polite" tabindex="0" role="region" aria-label="Bookmarks"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        // Route every dismissal path through closeModal so the dialog leaves
        // the shared stack and focus returns to the opener, just like modals
        // opened through window.openModal elsewhere in the app.
        modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('bookmarks-modal'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeModal('bookmarks-modal')));

        // Escape is the standard dismissal key for a role="dialog". Once
        // setupModalCloseHandlers() has run (the normal app path), the central
        // listener owns Escape for the topmost stacked dialog, so defer to it.
        // This local listener remains active only for hosts/tests that open the
        // dialog without the central handlers, keeping Escape dismissal there.
        document.addEventListener('keydown', (e) => {
            if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
            if (e.key !== 'Escape') return;
            if (modal.classList.contains('hidden')) return;
            e.preventDefault();
            closeModal('bookmarks-modal');
        });
    }

    const list = modal.querySelector('#bookmarks-list');
    if (bookmarks.length === 0) {
        window.BoundedList.dispose(list);
        list.innerHTML = '<div class="feature-empty">No bookmarks yet. Right-click a message to bookmark it.</div>';
    } else {
        // Only a bounded window of rows is mounted. The row markup is exactly
        // the old full-render template (same static escapers), so XSS guards
        // are unchanged; only the number of mounted nodes is capped.
        window.BoundedList.render(list, bookmarks, {
            getKey: (bm, index) => `bookmark:${index}:${String(bm?.id ?? '')}`,
            createItem: (bm) => {
                const template = document.createElement('template');
                template.innerHTML = `
                    <div class="feature-list-item" data-bookmark-id="${escapeAttribute(bm.id)}" data-bookmark-msg-id="${escapeAttribute(bm.message_id)}" data-bookmark-conv-id="${escapeAttribute(bm.conversation_id)}" role="button" tabindex="0" aria-label="Jump to bookmarked message">
                        <div class="feature-item-icon"><i class="ph ph-bookmark"></i></div>
                        <div class="feature-item-content">
                            <div class="feature-item-title">${escapeHtml(bm.label || (bm.message_content || '').substring(0, 80) || 'Bookmarked message')}</div>
                            <div class="feature-item-preview">${escapeHtml((bm.message_content || '').substring(0, 120))}</div>
                            <div class="feature-item-meta">${formatTimestamp(bm.created_at)}</div>
                        </div>
                        <button class="icon-btn feature-item-remove" data-bookmark-msg-id="${escapeAttribute(bm.message_id)}" title="Remove bookmark" aria-label="Remove bookmark">&times;</button>
                    </div>
                `;
                return template.content.firstElementChild;
            },
        });

        // Delegate both actions from the container: O(1) listeners instead of
        // two per bookmark, and they keep working across window swaps because
        // they are bound to the stable container, not to individual rows.
        if (!list.dataset.bookmarkHandlerBound) {
            // Removing is an async DELETE round-trip. Collapse repeat clicks on
            // the same bookmark into one in-flight request and expose a busy
            // state on the control. Scoped to this list's handler closure (the
            // same lifecycle as bookmarkHandlerBound), so it never leaks across
            // modals or account switches.
            const removeInFlight = new Set();
            list.addEventListener('click', async (e) => {
                const removeBtn = e.target.closest('.feature-item-remove');
                if (removeBtn) {
                    e.stopPropagation();
                    const msgId = removeBtn.dataset.bookmarkMsgId;
                    if (removeInFlight.has(msgId)) return;
                    removeInFlight.add(msgId);
                    removeBtn.disabled = true;
                    removeBtn.setAttribute?.('aria-busy', 'true');
                    try {
                        const res = await PlexiAPI.removeBookmark(msgId);
                        if (!res.error) {
                            const state = list.__boundedList;
                            const row = removeBtn.closest('.feature-list-item');
                            // The rebuild below detaches the clicked button. If it
                            // held focus, remember its slot so focus can land on a
                            // live control afterwards instead of falling to <body>.
                            const hadFocus = document.activeElement === removeBtn;
                            const slot = row
                                ? Array.prototype.indexOf.call(
                                    list.querySelectorAll('.feature-list-item'), row,
                                )
                                : -1;
                            if (state) {
                                const idx = state.items.findIndex(
                                    (bm) => String(bm?.message_id) === String(msgId),
                                );
                                if (idx !== -1) state.items.splice(idx, 1);
                                // Rebuild from the trimmed model so spacers and the
                                // mounted window stay consistent after a removal.
                                window.BoundedList.render(list, state.items, state.options);
                            } else if (row) {
                                row.remove();
                            }
                            // The empty state used to be painted only on the
                            // initial list fetch. Removing the last saved item
                            // rebuilt a zero-row bounded list and left a blank
                            // panel with no explanation or next action. Show
                            // the same cue the first empty fetch shows.
                            if (!list.querySelector('.feature-list-item')) {
                                window.BoundedList.dispose(list);
                                list.innerHTML = '<div class="feature-empty">No bookmarks yet. Right-click a message to bookmark it.</div>';
                            }
                            if (hadFocus) {
                                const rows = list.querySelectorAll('.feature-list-item');
                                const nextRow = rows[Math.min(Math.max(slot, 0), rows.length - 1)];
                                const nextBtn = nextRow && nextRow.querySelector('.feature-item-remove');
                                if (nextBtn) {
                                    nextBtn.focus();
                                } else {
                                    // No rows left: keep a focus stop in the modal so
                                    // the keyboard user is not dumped on <body>.
                                    if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
                                    list.focus();
                                }
                            }
                            window.showToast('Bookmark removed', 'success');
                        } else {
                            window.showToast('Failed to remove bookmark', 'error');
                        }
                    } finally {
                        removeInFlight.delete(msgId);
                        removeBtn.disabled = false;
                        removeBtn.removeAttribute?.('aria-busy');
                    }
                    return;
                }

                const row = e.target.closest('.feature-list-item[data-bookmark-id]');
                if (!row) return;
                const msgId = row.dataset.bookmarkMsgId;
                const convId = row.dataset.bookmarkConvId;
                if (!msgId) return;
                closeModal('bookmarks-modal');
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
            // Each bookmark row is the trigger that jumps to the bookmarked
            // message, but it used to be a plain <div> reachable only by
            // pointer. Make it a labelled button in the Tab order and route
            // Enter / Space through the same delegated click path above, so
            // keyboard users reach the identical navigation (channel switch
            // + scroll) that a mouse click performs. closeModal() in that
            // path restores focus to the dialog opener, so activation never
            // strands keyboard focus on a node that is about to be removed.
            list.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                const row = e.target.closest('.feature-list-item[data-bookmark-id]');
                // Only the row itself activates; the nested remove button keeps
                // its native button Enter/Space behaviour.
                if (!row || e.target !== row) return;
                e.preventDefault();
                row.click();
            });
            list.dataset.bookmarkHandlerBound = 'true';
        }
    }

    openModal('bookmarks-modal');
}

// The context-menu "Bookmark" action is an async POST. Collapse repeat
// activations for the same message while that POST is in flight: the menu has
// no persistent DOM row to hang a dataset flag on, so the guard is keyed by
// message id and kept at module scope. When the caller supplies the triggering
// control, carry the loading state there and always clear it in `finally` so a
// refused add never leaves a stuck disabled/busy button.
const addBookmarkInFlight = new Set();

export async function addBookmarkFromMessage(message, button = null) {
    if (!message || message.id == null) return;
    const messageKey = String(message.id);
    if (addBookmarkInFlight.has(messageKey)) return;

    const label = prompt('Bookmark label (optional):') || null;
    const channelId = AppState.currentChannel?.id;
    if (!channelId) return;

    addBookmarkInFlight.add(messageKey);
    if (button) {
        button.disabled = true;
        button.setAttribute?.('aria-busy', 'true');
    }
    try {
        const result = await PlexiAPI.addBookmark(message.id, channelId, label);
        if (result.error) {
            window.showToast('Failed to bookmark: ' + result.error.message, 'error');
        } else {
            window.showToast('Message bookmarked!', 'success');
        }
    } catch (err) {
        // request() throws on a fetch failure and only resolves with
        // `{error}` for HTTP responses. Without this catch a refused add
        // announced nothing and leaked an unhandled rejection.
        window.showToast('Failed to bookmark: ' + (err?.message || 'network error'), 'error');
    } finally {
        addBookmarkInFlight.delete(messageKey);
        if (button) {
            button.disabled = false;
            button.removeAttribute?.('aria-busy');
        }
    }
}