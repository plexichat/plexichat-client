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

            // The "N new messages" pill belongs to the list currently painted,
            // but the count is a single global (AppState.unreadBelowCount) and
            // the button lives in the shared container. Any move to present --
            // a channel switch replaying a saved offset, a new message while
            // pinned to the bottom, sending while scrolled up -- must drop the
            // outgoing channel's count, or the next channel shows "N new
            // messages" for messages that arrived somewhere else.
            this.clearUnreadBelow();

            // Stop bottom-follow work left over from an earlier force=true
            // call. Without this, a pending doScroll (100/500ms) or a still
            // observing ResizeObserver fires after a saved-offset restore and
            // snaps the reader back to the bottom, losing their place.
            const cancelBottomFollow = () => {
                if (container._scrollResizeObserver) {
                    container._scrollResizeObserver.disconnect();
                    container._scrollResizeObserver = null;
                }
                if (Array.isArray(container._scrollPinTimers)) {
                    for (const timer of container._scrollPinTimers) clearTimeout(timer);
                    container._scrollPinTimers = null;
                }
            };

            // A finite number means "restore the reader's saved offset", not
            // "pin to the bottom". A channel switch passes the offset captured
            // when leaving that channel so returning does not lose the reader's
            // place. Cancel any bottom-stick work first: restoring a position
            // above the bottom must not be dragged back down.
            if (typeof force === 'number' && Number.isFinite(force)) {
                cancelBottomFollow();
                // The restored offset is the new reference point. Without
                // this, a resize still in flight from the outgoing channel
                // would be treated as content growth under the old anchor and
                // drag the reader away from the restored position.
                if (container._scrollAnchor) container._scrollAnchor.reset();
                const target = Math.max(0, force);
                requestAnimationFrame(() => { container.scrollTop = target; });
                return;
            }

            const doScroll = () => {
                container.scrollTop = container.scrollHeight;
                // Pinning to the bottom establishes a new baseline: a resize
                // callback must not mistake content growth for a user scroll.
                if (container._scrollAnchor) container._scrollAnchor.capture();
            };

            requestAnimationFrame(doScroll);

            if (force) {
                cancelBottomFollow();

                // Track the teardown timer too so a numeric restore can cancel
                // it; the restore already disconnects the observer itself.
                const pinTimers = [];
                pinTimers.push(setTimeout(() => {
                    if (container._scrollResizeObserver) {
                        container._scrollResizeObserver.disconnect();
                        container._scrollResizeObserver = null;
                    }
                }, 5000));

                container._scrollResizeObserver = new ResizeObserver(() => {
                    if (this.isNearBottom(container, 200)) {
                        doScroll();
                    }
                });
                container._scrollResizeObserver.observe(list);
                pinTimers.push(setTimeout(doScroll, 100));
                pinTimers.push(setTimeout(doScroll, 500));
                container._scrollPinTimers = pinTimers;
            }
        },

        isNearBottom(container, threshold = 150) {
            if (!container) return true;
            return (container.scrollHeight - container.scrollTop <= container.clientHeight + threshold);
        },

        // Drop the unread-below counter together with everything that speaks
        // it: the pill text, the pill's live-region name and the button name.
        // Keeping them in one place stops a channel switch from painting a
        // count that belongs to the channel the reader just left.
        clearUnreadBelow() {
            const state = (typeof AppState !== "undefined" && AppState) || window.AppState;
            if (state) state.unreadBelowCount = 0;
            const bottom = document.getElementById("scroll-to-bottom-btn");
            if (!bottom) return;
            const countEl = bottom.querySelector(".new-messages-count");
            if (countEl) {
                countEl.textContent = "";
                countEl.removeAttribute("aria-label");
            }
            bottom.setAttribute("aria-label", "Scroll to bottom");
        },

        // The two floating controls below have CSS rules in messages.css and are
        // looked up by id across the message modules, but app.html only renders
        // #messages-container / #messages-list. Without this they never exist, so
        // the unread pill and the "jump to first unread" affordance are both dead.
        // Build them lazily into the live container (not document.body) so a
        // re-rendered container on account switch cannot keep a detached button.
        ensureScrollAffordances(list, container) {
            list = list || document.getElementById("messages-list");
            container = container || (list && (list.closest(".messages-container") || list.parentElement));
            if (!container) return null;

            const make = (id, className, text, withCount) => {
                let btn = document.getElementById(id);
                if (!btn || btn.parentElement !== container) {
                    btn = document.createElement("button");
                    btn.type = "button";
                    btn.id = id;
                    btn.className = className;
                    btn.textContent = text;
                    btn.setAttribute("aria-label", text);
                    if (withCount) {
                        const count = document.createElement("span");
                        count.className = "new-messages-count";
                        // The pill is the only cue for how many new messages arrived while the
                        // user scrolled up. Its parent button has a static aria-label that masks
                        // its subtree, so give the count its own live status role and keep a
                        // spoken label in sync (see MessageState.incrementUnreadBelow).
                        count.setAttribute("role", "status");
                        count.setAttribute("aria-live", "polite");
                        count.setAttribute("aria-atomic", "true");
                        btn.appendChild(count);
                    }
                    container.appendChild(btn);
                }
                return btn;
            };

            const bottom = make(
                "scroll-to-bottom-btn",
                "scroll-to-bottom-btn hidden",
                "Scroll to bottom",
                true,
            );
            const jump = make(
                "jump-to-last-read-btn",
                "jump-to-last-read-btn hidden",
                "Jump to unread",
                false,
            );
            if (!jump._wired) {
                jump._wired = true;
                jump.addEventListener("click", () => {
                    if (this.isAffordanceDisabled(jump)) return;
                    const currentList = document.getElementById("messages-list");
                    const currentContainer = currentList
                        ? (currentList.closest(".messages-container") || currentList.parentElement)
                        : null;
                    const divider = currentList && currentList.querySelector(".last-read-divider");
                    if (divider && currentContainer) {
                        const top = Math.max(
                            0,
                            (Number(divider.offsetTop) || 0) - (Number(currentContainer.clientHeight) || 0) / 2,
                        );
                        currentContainer.scrollTop = top;
                        if (top === 0 && typeof divider.scrollIntoView === "function") {
                            divider.scrollIntoView({ block: "center" });
                        }
                    }
                    // Acknowledge the batch the user just jumped to.
                    const state = (typeof AppState !== "undefined" && AppState) || window.AppState;
                    const channelId = state && state.currentChannel && state.currentChannel.id;
                    if (channelId && typeof PlexiAPI !== "undefined" && PlexiAPI.acknowledgeMessages) {
                        const messages = (state.messages || {})[channelId] || [];
                        const last = messages[messages.length - 1];
                        if (last) PlexiAPI.acknowledgeMessages(channelId, last.id).catch(() => {});
                    }
                });
            }
            // A native <button> maps Enter and Space to a click event. The
            // scroll-to-bottom / "N new messages" control was focusable and
            // named with the unread count but had no activation handler, so
            // keyboard and screen-reader users could reach and hear it yet
            // never jump to present. Wire click so both keys work; clear the
            // stale count and name without adding a live-region announcement.
            if (!bottom._wired) {
                bottom._wired = true;
                bottom.addEventListener("click", () => {
                    if (this.isAffordanceDisabled(bottom)) return;
                    this.scrollToBottom(true);
                    this.clearUnreadBelow();
                    this.setAffordanceHidden(bottom, true);
                });
            }
            // Both controls are born with `.hidden` (opacity:0 / pointer-events:none).
            // A class-only suppression still reads as an actionable button to assistive
            // tech, so mirror that initial visual state into the accessibility tree.
            this.setAffordanceHidden(bottom, bottom.classList.contains("hidden"));
            this.setAffordanceHidden(jump, jump.classList.contains("hidden"));
            return { bottom, jump };
        },

        // Keep the CSS-only `.hidden` suppression and the accessibility tree in step.
        // Native disabled removes the invisible control from the tab order; the
        // mirrored aria-disabled states the reason explicitly for screen readers.
        setAffordanceHidden(btn, hidden) {
            if (!btn) return;
            btn.classList.toggle("hidden", hidden);
            btn.disabled = hidden;
            if (hidden) btn.setAttribute("aria-disabled", "true");
            else btn.removeAttribute("aria-disabled");
        },

        // Fail closed at the activation boundary: a control announced as
        // disabled (or natively disabled) must never run its action, even
        // when a synthesized click reaches it from assistive tech or a test
        // DOM that does not honour the native disabled flag.
        isAffordanceDisabled(btn) {
            if (!btn) return true;
            if (btn.disabled === true) return true;
            if (typeof btn.getAttribute !== "function") return false;
            return btn.getAttribute("aria-disabled") === "true";
        },

        // Pure derivation of the "first unread" anchor from live state. Nothing is
        // cached on the module, so a same-tab account switch (which swaps
        // AppState.currentUser/currentChannel and clears lastRead in lifecycle.js)
        // can never surface a previous account's divider or message id.
        computeUnreadJumpTarget(messages, lastRead, channelId) {
            const list = Array.isArray(messages) ? messages : [];
            const marker = lastRead && lastRead[String(channelId)];
            const id = marker && marker.messageId;
            if (id == null) return null;
            const target = String(id);
            for (let i = 0; i < list.length; i += 1) {
                if (String(list[i] && list[i].id) === target) {
                    if (i + 1 >= list.length) return null;
                    return { anchorId: target, dividerIndex: i + 1, unreadCount: list.length - i - 1 };
                }
            }
            return null;
        },

        syncJumpToLastRead(list, container) {
            const affordances = this.ensureScrollAffordances(list, container);
            if (!affordances) return false;
            const state = (typeof AppState !== "undefined" && AppState) || window.AppState;
            const channelId = state && state.currentChannel && state.currentChannel.id;
            const target = channelId
                ? this.computeUnreadJumpTarget(
                    (state.messages || {})[channelId],
                    state.lastRead || {},
                    channelId,
                )
                : null;
            if (target) {
                this.setAffordanceHidden(affordances.jump, false);
                return true;
            }
            this.setAffordanceHidden(affordances.jump, true);
            return false;
        },

        // Keep the reader's place when message content changes height under
        // them: a late attachment image, a loaded embed, a font swap. Native
        // scroll anchoring covers some engines, but it is lost whenever the
        // anchored row is replaced by a repaint, and some engines have none at
        // all. Track one visible row instead: remember its top offset relative
        // to the viewport on every scroll frame, and after the list resizes
        // move scrollTop by the same amount the row moved. A reader who was at
        // the bottom stays pinned there -- a resize must not silently unpin
        // them and surface the "scroll to bottom" button.
        setupScrollAnchor(list, container) {
            if (!list || !container || typeof ResizeObserver === 'undefined') return null;
            if (container._scrollAnchorObserver) return container._scrollAnchor;

            let anchorElement = null;
            let anchorMessageId = null;
            let anchorOffset = 0;
            let pinnedToBottom = true;

            const capture = () => {
                pinnedToBottom = this.isNearBottom(container, 150);
                anchorElement = null;
                anchorMessageId = null;
                anchorOffset = 0;
                const rows = typeof list.querySelectorAll === 'function'
                    ? list.querySelectorAll('.message')
                    : [];
                const top = Math.max(0, Number(container.scrollTop) || 0);
                // Rows are in document order, so their offsets are monotonic:
                // binary search for the first row whose bottom edge is still
                // below the viewport top. One anchor read per frame, not one
                // per mounted row.
                let lo = 0;
                let hi = rows.length - 1;
                while (lo <= hi) {
                    const mid = (lo + hi) >> 1;
                    const row = rows[mid];
                    const bottom = (Number(row.offsetTop) || 0) + (Number(row.offsetHeight) || 0);
                    if (bottom > top) {
                        anchorElement = row;
                        hi = mid - 1;
                    } else {
                        lo = mid + 1;
                    }
                }
                if (anchorElement) {
                    anchorMessageId = anchorElement.dataset ? anchorElement.dataset.messageId : null;
                    anchorOffset = top - (Number(anchorElement.offsetTop) || 0);
                }
            };

            const apply = () => {
                // The virtual list owns scroll restoration across window
                // swaps; adjusting here would fight its estimate-based spacers.
                if (list._virtual) { capture(); return; }
                if (pinnedToBottom) {
                    container.scrollTop = container.scrollHeight;
                    capture();
                    return;
                }
                // A repaint may have replaced the anchor row; find its
                // successor by message id before giving up.
                let target = anchorElement && anchorElement.isConnected !== false ? anchorElement : null;
                if (!target && anchorMessageId != null) {
                    const rows = typeof list.querySelectorAll === 'function'
                        ? list.querySelectorAll('.message')
                        : [];
                    for (const row of rows) {
                        if (row.dataset && String(row.dataset.messageId) === String(anchorMessageId)) {
                            target = row;
                            break;
                        }
                    }
                }
                if (!target) { capture(); return; }
                const desired = (Number(target.offsetTop) || 0) + anchorOffset;
                if (Math.abs((Number(container.scrollTop) || 0) - desired) >= 1) {
                    container.scrollTop = Math.max(0, desired);
                }
                capture();
            };

            container._scrollAnchor = {
                capture,
                apply,
                reset() {
                    anchorElement = null;
                    anchorMessageId = null;
                    anchorOffset = 0;
                    pinnedToBottom = false;
                },
            };
            container._scrollAnchorObserver = new ResizeObserver(apply);
            container._scrollAnchorObserver.observe(list);
            capture();
            return container._scrollAnchor;
        },

        setupScrollListener(list, loadOlderCallback) {
            const container = list?.closest(".messages-container") || list?.parentElement;
            if (!container) return;
            // .messages-container is shared by every channel and survives a
            // switch, so this runs again with the newly opened channel's
            // callback. Always keep the latest one: the listener below is
            // installed once, and returning early here left it closed over the
            // FIRST channel's callback -- scrolling up in any later channel
            // then loaded older rows into that first channel and repainted it
            // over the conversation on screen.
            container._loadOlderCallback = loadOlderCallback;
            if (container._scrollListenerSetup) return;
            container._scrollListenerSetup = true;
            this.ensureScrollAffordances(list, container);
            this.setupScrollAnchor(list, container);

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

                // Refresh the resize anchor from the position the reader is
                // actually looking at, after any window swap settled.
                if (container._scrollAnchor) container._scrollAnchor.capture();

                const nearBottom = this.isNearBottom(container, 150);
                
                // nearTop: scrolled near the top of the content
                // We use a small buffer like 100px
                const nearTop = container.scrollTop < 100;

                if (nearBottom) {
                    const scrollBtn = document.getElementById("scroll-to-bottom-btn");
                    if (scrollBtn) this.setAffordanceHidden(scrollBtn, true);
                    this.clearUnreadBelow();
                    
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
                    this.setAffordanceHidden(document.getElementById("scroll-to-bottom-btn"), false);
                }

                // Keep the jump-to-unread control in step with the live read marker
                // and the current account/channel. Re-derived on every frame so an
                // account switch or a fresh lastRead payload updates it immediately.
                this.syncJumpToLastRead(list, container);

                if (nearTop && !isLoadingOlder && container.scrollHeight > container.clientHeight
                    && typeof container._loadOlderCallback === 'function') {
                    isLoadingOlder = true;
                    // The reset has to be in `finally`. It used to sit after a bare
                    // `await`, so any rejection from loadOlderCallback left the
                    // latch stuck true for the lifetime of the container and
                    // pagination silently stopped working after a single failed
                    // page fetch -- with nothing in the console, because the scroll
                    // handler's own rejection was unobserved.
                    try {
                        // Read at call time, not from this closure: the callback
                        // is rebound above on every channel switch.
                        await container._loadOlderCallback(container);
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
