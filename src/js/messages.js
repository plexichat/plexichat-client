/**
 * Plexichat Message Handling
 * Bridge for functional modules to legacy global scripts.
 */

import { escapeHtml } from './ui/sanitize.js';
import { bindMediaTranscriptButtons } from './ui/media-transcript.js';
import { runJoinRequest, applyDeadInviteParking } from './modules/servers/join-button-feedback.js';
import { bindOpenServerButtons } from './modules/messages/server-invite-actions.js';
import { applyPollOptionTabindex } from './modules/messages/poll-roving-tabindex.js';
import { stampCompactGroupLastRow } from './modules/messages/message-grouping.js';

(function() {
    // Focus target captured when an edit starts. Cancel (button, Escape or a
    // successful save) hands focus back here instead of leaving keyboard users
    // stranded in the now-empty composer.
    let editReturnFocus = null;

    const findMessageElement = (messageId) => {
        if (messageId == null || messageId === '') return null;
        const target = String(messageId);
        // Message ids come from gateway/REST payloads and are untrusted. The old
        // code interpolated them into an attribute selector, falling back to the
        // raw value whenever the replaceable window.escapeCssSelector bridge was
        // absent. A quote/bracket payload (e.g. `x"],[data-message-id="victim`)
        // then widened the selector to hit an unrelated row, or threw a
        // SyntaxError that aborted the delete/edit flow. Compare the attribute
        // value as data instead: the selector is a constant and cannot be
        // influenced by the id at all.
        const rows = document.querySelectorAll('[data-message-id]');
        for (const row of rows) {
            if (String(row.getAttribute('data-message-id')) === target) return row;
        }
        return null;
    };
    window.findMessageElement = findMessageElement;

    // Deleting a message detaches the focused row (or its Delete button),
    // which otherwise drops keyboard focus onto <body>. Move focus to the
    // adjacent message row -- the row that slid into the removed slot, or the
    // next row when the last message went away -- and to the list container
    // when the channel is empty. Only react when focus was inside the removed
    // row so remote deletes never steal focus from the composer.
    const removeMessageElement = (el) => {
        if (!el) return;
        const hadFocus = el.contains(document.activeElement);
        const list = el.parentElement;
        const adjacent = (step) => {
            let sibling = step < 0 ? el.previousElementSibling : el.nextElementSibling;
            while (sibling) {
                if (sibling.matches?.('.message[tabindex]')) return sibling;
                sibling = step < 0 ? sibling.previousElementSibling : sibling.nextElementSibling;
            }
            return null;
        };
        const nextRow = hadFocus ? (adjacent(-1) || adjacent(1)) : null;
        el.remove();
        if (!hadFocus) return;
        if (nextRow?.isConnected && typeof nextRow.focus === 'function') {
            nextRow.focus();
        } else if (list?.isConnected) {
            if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
            list.focus();
        }
    };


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
    
    // Core Message Loading Bridge
    window.loadMessages = (channelId) => state.loadMessages(
        channelId, 
        (id, force, restoreTarget) => ui.renderMessages(
            id,
            { setupMessageEventHandlers: window.setupMessageEventHandlers },
            force,
            restoreTarget,
        ),
        (force) => scroller.scrollToBottom(force)
    );

    // Messaging Operations
    window.deleteMessage = (messageId) => state.deleteMessage(messageId, {
        onMessageDeleteRender: (data) => {
            const activeChannelId = AppState.currentChannel?.id;
            const eventChannelId = data.channel_id;
            if (activeChannelId && (String(activeChannelId) === String(eventChannelId) || !eventChannelId)) {
                // SECURITY: Targeted DOM removal instead of full rerender
                const el = findMessageElement(data.id || data.message_id);
                removeMessageElement(el);
            }
        },
        // Visible pending state for the async DELETE. The in-flight guard in
        // MessageState already drops repeat clicks; this makes the wait
        // legible (and tells assistive tech the row is busy) and restores the
        // controls when a refused or thrown request leaves the row in place.
        onMessageDeletePending: (data) => {
            const el = findMessageElement(data.id || data.message_id);
            if (!el) return;
            const busy = data.pending === true;
            if (busy) el.setAttribute('aria-busy', 'true');
            else el.removeAttribute('aria-busy');
            el.classList.toggle('message-deleting', busy);
            el.querySelectorAll('.delete-btn').forEach((btn) => {
                btn.disabled = busy;
                if (busy) btn.setAttribute('aria-busy', 'true');
                else btn.removeAttribute('aria-busy');
            });
        }
    });

    window.sendMessage = (...args) => state.sendMessage(...args);
    window.editMessage = (...args) => state.editMessage(...args);
    // window.addReaction / window.removeReaction are owned by
    // modules/messages/message-reactions.js. Rebinding them here to the
    // MessageState stubs shadowed the optimistic implementation (this bridge
    // loads last), so a picked emoji skipped its optimistic update entirely.
    window.toggleReaction = (...args) => state.toggleReaction(...args);
    window.pinMessage = (...args) => state.pinMessage(...args);
    window.unpinMessage = (...args) => state.unpinMessage(...args);
    window.searchMessages = (...args) => state.searchMessages(...args);
    window.voteOnPoll = (...args) => state.voteOnPoll(...args);
    window.changePollVote = (...args) => state.changePollVote(...args);
    window.fetchPollResults = (...args) => state.fetchPollResults(...args);

    // Event Handlers
    window.handleNewMessage = (data) => state.handleNewMessage(data, {
        onNewMessageRender: (msg) => {
            const list = document.getElementById("messages-list");
            if (!list) return;
            const wasAtBottom = scroller.isNearBottom(list.parentElement, 150);
            list.querySelector(".no-messages")?.remove();
            const msgEl = ui.createMessageElement(msg, AppState.messages[msg.channel_id], AppState.messages[msg.channel_id].length - 1, { setupMessageEventHandlers: window.setupMessageEventHandlers });
            list.appendChild(msgEl);
            stampCompactGroupLastRow(msgEl);
            const myId = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
            const isOwnMessage = String(msg.author_id) === myId || msg._isOwnMessage;
            if (wasAtBottom || isOwnMessage) {
                scroller.scrollToBottom(true);
                if (!isOwnMessage && document.hasFocus()) setTimeout(() => PlexiAPI.acknowledgeMessages(msg.channel_id, msg.id), 100);
            } else {
                state.incrementUnreadBelow();
            }
        }
    });

    window.handleMessageUpdate = (data) => state.handleMessageUpdate(data, {
        onMessageUpdateRender: (msg, index) => {
            const el = findMessageElement(msg.id);
            if (el) {
                const newEl = ui.createMessageElement(msg, AppState.messages[msg.channel_id], index, { setupMessageEventHandlers: window.setupMessageEventHandlers });
                el.replaceWith(newEl);
                stampCompactGroupLastRow(newEl);
            }
        }
    });

    window.handleMessageDelete = (data) => state.handleMessageDelete(data, {
        onMessageDeleteRender: (data) => {
            const activeChannelId = AppState.currentChannel?.id;
            const eventChannelId = data.channel_id;
            if (activeChannelId && (String(activeChannelId) === String(eventChannelId) || !eventChannelId)) {
                // SECURITY: Targeted DOM removal instead of full rerender
                const msgId = data.id || data.message_id;
                const el = findMessageElement(msgId);
                const prevRow = el?.previousElementSibling || null;
                removeMessageElement(el);
                stampCompactGroupLastRow(prevRow);
                
                // Update AppState
                if (AppState.messages[eventChannelId]) {
                    AppState.messages[eventChannelId] = AppState.messages[eventChannelId].filter(m => String(m.id) !== String(msgId));
                }
            }
        }
    });

    window.handleTypingStart = (data) => state.handleTypingStart(data);
    window.handleTypingStop = (data) => state.handleTypingStop(data);
    window.updateTypingIndicator = () => ui.updateTypingIndicator();

    // Attachment interaction bridges (PDF preview + attachment report button).
    // These live on MessageUI but are invoked from setupMessageEventHandlers.
    window.openPdfPreview = (url, filename) => ui.openPdfPreview(url, filename);
    window.showReportImageModal = (message, attachmentIndex) => ui.showReportImageModal(message, attachmentIndex);

    // UI Rendering Bridge
    window.renderMessages = (channelId, options) => ui.renderMessages(channelId, options || { setupMessageEventHandlers: window.setupMessageEventHandlers });
    window.renderMessage = (message, messages, index, options) => ui.createMessageElement(message, messages, index, options || { setupMessageEventHandlers: window.setupMessageEventHandlers });

    /**
     * Set up event handlers for a message element
     */
    window.setupMessageEventHandlers = (element, message) => {
        // Service events are not addressable: there is no author to open a
        // profile for and reply/react actions would be rejected server-side.
        if (window.MessageRenderer?.isSystemMessage?.(message)) return;

        const emojiBtn = element.querySelector(".emoji-btn");
        const replyBtn = element.querySelector(".reply-btn");
        const editBtn = element.querySelector(".edit-btn");
        const deleteBtn = element.querySelector(".delete-btn");

        emojiBtn?.addEventListener("click", (e) => {
            // Anchor the picker to the button, not the <i> glyph inside it:
            // e.target is the glyph, whose box sits inside the button's
            // padding, so the popover opened offset from the button.
            const rect = e.currentTarget.getBoundingClientRect();
            window.EmojiPicker?.show(rect.left, rect.top, (emoji) => {
                window.addReaction?.(message.id, emoji);
            }, AppState.currentServer?.id);
        });

        replyBtn?.addEventListener("click", () => window.setReplyTo(message));
        editBtn?.addEventListener('click', () => window.startEditMessage(message));
        deleteBtn?.addEventListener('click', () => window.deleteMessage(message.id));

        const readTick = element.querySelector(".status-icon.read");
        readTick?.addEventListener("click", (e) => {
            e.stopPropagation();
            window.showReadersList(message);
        });

        // Reaction chips carry an aria-label in the renderer but no native
        // tooltip, so sighted mouse users got no hover feedback on what a chip
        // means or whether they had added it. Mirror the accessible name into
        // a title, sourced from this message's own tally/ownership so an
        // account switch (which re-renders the row) can never leave a stale
        // tooltip behind.
        element.querySelectorAll(".reaction").forEach(el => {
            const reaction = (message.reactions || []).find(r => r.emoji === el.dataset.emoji);
            if (reaction) {
                const count = Number(reaction.count) || 0;
                const noun = count === 1 ? "reaction" : "reactions";
                const owned = reaction.me === true ? ", including yours" : "";
                el.title = `${reaction.emoji}: ${count} ${noun}${owned}`;
            }
            el.addEventListener("click", () => window.toggleReaction(message.id, el.dataset.emoji));
        });

        element.querySelectorAll(".automod-audit-link").forEach(link => link.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const violationId = link.dataset.violationId;
            if (violationId && typeof window.showAutoModAuditModal === 'function') {
                window.showAutoModAuditModal(violationId);
            }
        }));

        element.querySelectorAll(".attachment-report-btn").forEach(btn => btn.addEventListener("click", (e) => {
            e.preventDefault(); e.stopPropagation();
            const all = element.querySelectorAll(".attachment-image");
            const idx = Array.from(all).indexOf(btn.closest(".attachment-image"));
            const reportMsg = { ...message, attachments: Array.from(all).map((att, i) => ({ url: att.dataset.attachmentUrl, filename: att.dataset.attachmentFilename, hash: att.dataset.attachmentHash || message.attachments?.[i]?.hash || null })) };
            window.showReportImageModal(reportMsg, idx >= 0 ? idx : 0);
        }));

        // Video/audio attachments expose the existing conversation transcript
        // export instead of a placeholder caption toggle. Resolve the channel
        // at click time so a switch never leaves a stale id bound.
        bindMediaTranscriptButtons(element, () => message.channel_id || window.AppState?.currentChannel?.id);

        element.querySelectorAll(".join-server-btn").forEach(btn => {
            // A re-rendered embed must not resurrect an enabled button for
            // an invite already parked as dead this session.
            applyDeadInviteParking(btn, btn.dataset.inviteCode);
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                if (typeof window.joinServer === 'function') {
                    const outcome = await runJoinRequest(
                        btn,
                        () => window.joinServer(btn.dataset.inviteCode),
                        (message) => window.showToast(message, 'error'),
                        btn.dataset.inviteCode,
                    );
                    if (outcome === 'joined') btn.classList.add('success');
                }
            });
        });

        // "Already Joined" is an action, not a status badge: it must take the
        // member to the server. The handler was lost in the renderer
        // consolidation, leaving the button inert.
        bindOpenServerButtons(element, (serverId) => window.selectServer(serverId));

        element.querySelectorAll(".clickable-pdf").forEach(card => {
            // One activation path shared by pointer and keyboard so Enter/Space
            // open the very same preview a click does. openModal() records the
            // focused tile and closeModal() restores focus back to it.
            const openPreview = (e) => {
                e.stopPropagation();
                window.openPdfPreview(card.dataset.url, card.dataset.filename);
            };
            card.addEventListener("click", openPreview);
            card.addEventListener("keydown", (e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                openPreview(e);
            });
        });

        element.querySelector(".message-reply-ref")?.addEventListener("click", (e) => {
            e.stopPropagation();
            window.scrollToMessage(e.currentTarget.dataset.replyId);
        });

        const openProfile = () => {
            if (typeof window.showMemberProfile === "function") {
                window.showMemberProfile({ user_id: message.author_id, id: message.author_id, username: message.author_username, avatar_url: message.author_avatar_url });
            }
        };

        // Poll event handlers. Voting is an async round-trip: a rapid
        // double-click (or a slow network) used to fire the same vote twice
        // with no visual acknowledgement. Guard re-entry and expose an
        // in-flight state on the clicked control. The flag is local to this
        // handler setup, so a re-render (including an account switch that
        // re-renders rows) starts with a clean state.
        let pollVoteInFlight = false;
        const submitPollVote = (btn, pollId, optionIds) => {
            if (pollVoteInFlight) return;
            pollVoteInFlight = true;
            btn.disabled = true;
            btn.setAttribute?.("aria-busy", "true");
            const isChange = !!message._forceVoteMode; // Change-vote mode issues PUT, not POST
            // _forceVoteMode stays set until the vote succeeds so a failed
            // change-vote retries as a change (PUT) rather than a first vote.
            const voteRequest = isChange
                ? window.changePollVote(message.id, pollId, optionIds)
                : window.voteOnPoll(message.id, pollId, optionIds);
            Promise.resolve(voteRequest).then((ok) => {
                if (ok !== false) message._forceVoteMode = false;
            }).catch((error) => {
                // A rejected request (network/transport failure) never reaches
                // MessageState's error toast -- that path only handles a
                // resolved { error } response. Without an announced failure
                // here the control simply reverts to idle and the vote looks
                // like it silently vanished. Surface an assertive error so AT
                // hears it, and keep _forceVoteMode set so a failed change
                // vote retries as a change (PUT), not a first vote (POST).
                if (typeof window.showToast === "function") {
                    const detail = error && error.message ? error.message : "network error";
                    window.showToast("Failed to vote: " + detail, "error");
                }
            }).finally(() => {
                // Restore so a failed vote can be retried; on success the
                // results re-render replaces this element anyway.
                pollVoteInFlight = false;
                btn.disabled = false;
                btn.removeAttribute?.("aria-busy");
            });
        };

        element.querySelectorAll(".poll-option-button").forEach(btn => btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const pollContainer = btn.closest(".message-poll");
            const pollId = pollContainer.dataset.pollId;
            const optionId = btn.dataset.optionId;
            submitPollVote(btn, pollId, [optionId]);
        }));
            // Single-choice options expose role="radio" with a roving tabindex.
            // Arrow/Home/End move focus between options without casting a vote;
            // Enter/Space still activates the focused button via its native click.
            const pollOptionButtons = Array.from(element.querySelectorAll(".poll-option-button"));
            pollOptionButtons.forEach((btn, index) => btn.addEventListener("keydown", (e) => {
                const forward = e.key === "ArrowRight" || e.key === "ArrowDown";
                const backward = e.key === "ArrowLeft" || e.key === "ArrowUp";
                if (!forward && !backward && e.key !== "Home" && e.key !== "End") return;
                e.preventDefault();
                let next;
                if (e.key === "Home") next = 0;
                else if (e.key === "End") next = pollOptionButtons.length - 1;
                else next = (index + (forward ? 1 : -1) + pollOptionButtons.length) % pollOptionButtons.length;
                applyPollOptionTabindex(pollOptionButtons, next);
                const target = pollOptionButtons[next];
                target.focus?.();
            }));

        element.querySelectorAll(".poll-results-btn").forEach(btn => btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const pollId = btn.dataset.pollId;
            window.fetchPollResults(message.id, pollId);
        }));

        element.querySelectorAll(".poll-change-vote-btn").forEach(btn => btn.addEventListener("click", (e) => {
            e.stopPropagation();
            message._forceVoteMode = true;
            // Re-render this message in vote mode
            const activeChannelId = AppState.currentChannel?.id;
            if (activeChannelId) {
                const el = findMessageElement(message.id);
                if (el) {
                    const messages = AppState.messages[activeChannelId] || [];
                    const index = messages.findIndex(m => String(m.id) === String(message.id));
                    const newEl = window.renderMessage(message, messages, index);
                    el.replaceWith(newEl);
                    stampCompactGroupLastRow(newEl);
                }
            }
        }));

        element.querySelectorAll(".poll-vote-submit").forEach(btn => btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const pollId = btn.dataset.pollId;
            const pollContainer = btn.closest(".message-poll");
            const selectedOptions = Array.from(pollContainer.querySelectorAll(".poll-option-checkbox:checked"))
                .map(cb => cb.dataset.optionId);
            if (selectedOptions.length === 0) {
                if (typeof showToast === 'function') window.showToast("Please select at least one option", "error");
                return;
            }
            submitPollVote(btn, pollId, selectedOptions);
        }));

        // The author name and avatar open the member profile on click, but were
        // bare <span>/<div> nodes with no keyboard path. Make both labelled button
        // tab stops and route Enter / Space through the same openProfile handler
        // a pointer click uses. The profile dialog remembers its opener and
        // restores focus on close, so activation never strands keyboard focus.
        const profileOpenerLabel = `View profile of ${message.author_username || "user"}`;
        const wireProfileTrigger = (selector) => {
            const trigger = element.querySelector(selector);
            if (!trigger) return;
            if (!trigger.hasAttribute("role")) trigger.setAttribute("role", "button");
            if (!trigger.hasAttribute("tabindex")) trigger.setAttribute("tabindex", "0");
            if (!trigger.hasAttribute("aria-label")) trigger.setAttribute("aria-label", profileOpenerLabel);
            if (trigger.dataset.profileKeybound === "1") return;
            trigger.dataset.profileKeybound = "1";
            trigger.addEventListener("click", openProfile);
            trigger.addEventListener("keydown", (event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                openProfile();
            });
        };
        wireProfileTrigger(".clickable-author");
        wireProfileTrigger(".clickable-avatar");
        // The message row is the only trigger for its actions menu (Reply /
        // React / Copy / Pin / Edit / Delete / Report ...). The renderer already
        // makes it a focusable tab stop; add the standard Shift+F10 /
        // ContextMenu-key invocation so keyboard and screen-reader users can
        // reach those actions without a right-click. Focus into/out of the
        // menu itself is handled by ContextMenu.show()/hide().
        element.setAttribute('aria-haspopup', 'menu');
        element.addEventListener("contextmenu", (e) => window.showMessageContextMenu(e, message));
        element.addEventListener("keydown", (e) => {
            if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
            e.preventDefault();
            window.showMessageContextMenu(e, message);
        });
    };

    window.setReplyTo = (message) => {
        AppState.replyingTo = message;
        let indicator = document.querySelector(".reply-indicator");
        if (!indicator) {
            indicator = document.createElement("div"); indicator.className = "reply-indicator";
            document.getElementById("message-input-container")?.prepend(indicator);
        }
        // message.author_username / message.content come from gateway/REST
        // payloads. Escape with the statically imported helper, NOT the
        // mutable `window.escapeHtml` bridge: a page script or DOM clobbering
        // can replace that global with an identity function, which turned
        // this innerHTML template into a stored-XSS sink (the reply indicator
        // is the one message surface here with no sanitizer downstream).
        indicator.innerHTML = `<span>Replying to</span><span class="reply-author">${escapeHtml(message.author_username || "Unknown")}</span><span class="reply-content">${escapeHtml((message.content || "").substring(0, 50))}</span><button class="cancel-reply" aria-label="Cancel reply">&times;</button>`;
        indicator.setAttribute("role", "status");
        indicator.setAttribute("aria-live", "polite");
        indicator.querySelector(".cancel-reply").addEventListener("click", window.clearReplyTo);
        document.getElementById("message-input")?.focus();
    };

    window.clearReplyTo = () => {
        AppState.replyingTo = null;
        const indicator = document.querySelector(".reply-indicator");
        // Cancelling via the indicator's × button (click, or keyboard
        // Enter/Space on it) leaves focus on that button; removing the
        // indicator then drops it onto <body>, stranding keyboard users at
        // the top of the page -- the same trap cancelEdit already avoids.
        // Only react when focus was inside the indicator being removed, so
        // programmatic clears (post-send, Escape in the composer) never
        // steal focus from wherever the user currently is.
        const hadFocus = !!indicator?.contains(document.activeElement);
        indicator?.remove();
        if (hadFocus) {
            document.getElementById("message-input")?.focus();
        }
    };

    // Editing rewrites the shared composer textarea programmatically, so no
    // `input` event fires and its inline auto-size height goes stale: a long
    // message opens clipped behind a scrollbar, and cancelling an edit can
    // leave an empty box pinned at the 220px cap. The composer listens for
    // `composer:resize`; dispatch it from the input's own realm so the event
    // constructor matches the element (non-browser hosts reject the global one).
    const requestComposerResize = (input) => {
        if (!input) return;
        const view = input.ownerDocument?.defaultView;
        const EventCtor = view?.Event || (typeof Event !== 'undefined' ? Event : null);
        if (EventCtor) input.dispatchEvent(new EventCtor('composer:resize'));
    };

    window.startEditMessage = (message) => {
        // Never silently discard a dirty edit draft: starting an edit for
        // another message used to overwrite the composer, losing the text
        // typed for the message already being edited. Warn and keep the
        // current draft (and its return-focus target) until it is saved or
        // cancelled. An untouched edit may still be switched away from.
        const currentInput = document.getElementById("message-input");
        const currentEdit = AppState.editingMessage;
        if (currentEdit && currentInput &&
            currentInput.value !== (currentEdit.content ?? "")) {
            if (typeof window.showToast === "function") {
                window.showToast(
                    "You have unsaved changes. Save or cancel your current edit before starting another.",
                    "warning",
                );
            }
            currentInput.focus();
            return;
        }
        AppState.editingMessage = message;
        // Capture the control the user came from before focusing the composer.
        const trigger = document.activeElement;
        editReturnFocus = trigger && trigger !== document.body && trigger.isConnected
            ? trigger : null;
        const input = document.getElementById("message-input");
        const form = document.getElementById("message-form");
        if (input) {
            input.value = message.content;
            input.dataset.editId = message.id;
            input.focus();
            requestComposerResize(input);
        }
        if (form) {
            form.classList.add("editing");
            
            // Add editing indicator if it doesn't exist
            let indicator = document.querySelector(".edit-indicator");
            if (!indicator) {
                indicator = document.createElement("div");
                indicator.className = "edit-indicator";
                document.getElementById("message-input-container")?.prepend(indicator);
            }
            indicator.innerHTML = `<span>Editing message</span><span class="edit-hint">Enter to save &middot; Esc to cancel</span><button class="cancel-edit" aria-label="Cancel edit">&times;</button>`;
            indicator.setAttribute("role", "status");
            indicator.setAttribute("aria-live", "polite");
            indicator.querySelector(".cancel-edit").addEventListener("click", window.cancelEdit);
        }
    };

    // `scope` is supplied by the edit PATCH continuation ({ messageId,
    // channelId }). By the time a slow response lands the user may have
    // switched channels -- the switch already cleared the old edit marker and
    // restored the new channel's draft -- or started another edit. Tearing
    // down the composer then would wipe state that no longer belongs to the
    // response. Cancel buttons pass their click event (which carries no
    // messageId), so the interactive cancel keeps its unconditional behaviour.
    // Returns true when the edit was torn down.
    window.cancelEdit = (scope) => {
        if (scope && typeof scope === "object" && scope.messageId != null) {
            const sameMessage = String(scope.messageId) === String(AppState.editingMessage?.id ?? "");
            const sameChannel = scope.channelId == null ||
                String(scope.channelId) === String(AppState.currentChannel?.id ?? "");
            const input = document.getElementById("message-input");
            const sameTarget = !input ||
                String(input.dataset.editId ?? "") === String(scope.messageId);
            if (!sameMessage || !sameChannel || !sameTarget) return false;
        }
        AppState.editingMessage = null;
        const input = document.getElementById("message-input");
        const form = document.getElementById("message-form");
        if (input) {
            input.value = "";
            delete input.dataset.editId;
            requestComposerResize(input);
        }
        if (form) {
            form.classList.remove("editing");
        }
        document.querySelector(".edit-indicator")?.remove();
        const target = editReturnFocus;
        editReturnFocus = null;
        if (target && target.isConnected && typeof target.focus === "function") {
            target.focus();
        } else {
            input?.focus();
        }
        return true;
    };

    // A 409 EDIT_CONFLICT (another edit landed while this one was open) used to
    // surface only as a transient toast telling the user to copy their text and
    // retry -- with no way to do either, and the rendered message still holding
    // the stale CAS token, so every retry conflicted again. MessageState
    // refreshes the token from the 409 body and calls this seam; the edit
    // indicator stays open with the two recovery actions. Returns true when the
    // composer was still editing that message and took over the notice.
    window.showEditConflict = ({ messageId, channelId } = {}) => {
        const input = document.getElementById("message-input");
        if (!input || String(input.dataset.editId ?? "") !== String(messageId ?? "")) return false;
        if (channelId != null && AppState.currentChannel &&
            String(AppState.currentChannel.id) !== String(channelId)) return false;
        const indicator = document.querySelector(".edit-indicator");
        if (!indicator) return false;
        indicator.setAttribute("role", "alert");
        indicator.setAttribute("aria-live", "assertive");
        indicator.innerHTML = `<span>This message changed while you were editing</span><span class="edit-hint">Retry to save your text over it, or copy it first</span><button type="button" class="btn btn-secondary btn-sm edit-conflict-retry">Retry</button><button type="button" class="btn btn-secondary btn-sm edit-conflict-copy">Copy text</button><button class="cancel-edit" aria-label="Cancel edit">&times;</button>`;
        indicator.querySelector(".cancel-edit")?.addEventListener("click", window.cancelEdit);
        indicator.querySelector(".edit-conflict-copy")?.addEventListener("click", () => {
            if (typeof window.copyToClipboard === "function") {
                window.copyToClipboard(input.value, "Edit text copied");
            }
        });
        indicator.querySelector(".edit-conflict-retry")?.addEventListener("click", () => {
            // Same submit path as Enter, so the composer's in-flight guard,
            // pending state and failure handling all still apply.
            const form = document.getElementById("message-form");
            if (form && typeof form.requestSubmit === "function") form.requestSubmit();
            else form?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
        });
        return true;
    };
})();
