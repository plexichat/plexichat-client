/**
 * Message Virtual List Module
 *
 * Windowed ("virtual") rendering for large message lists. The rest of the
 * messages module keeps its simple full/initial-window render paths; this
 * helper only takes over once a channel grows past VIRTUALIZE_THRESHOLD.
 *
 * Design notes
 * ------------
 * * Only the rows inside the viewport (plus a buffer) become DOM nodes. Two
 *   spacer elements account for the off-screen rows, so the container keeps
 *   roughly the same scroll height as a fully rendered list.
 * * Scroll position is captured before a window swap and restored after it.
 *   Because the spacers are sized from the same height estimate used to pick
 *   the window, a restored scrollTop lands on the same logical messages — no
 *   jump, and no dependence on browser-specific innerHTML scroll resetting.
 * * Window changes are driven by the existing scroll listener (one rAF per
 *   burst), and a swap only happens when the computed [start,end) actually
 *   changes. Idle scrolling therefore never touches the DOM.
 *
 * The module is intentionally DOM-light and side-effect free at import time so
 * it can be unit-tested with happy-dom without a full application bootstrap.
 */

(function (root) {
    'use strict';

    const MessageVirtualList = {
        VIRTUAL_SCROLL_ENABLED: true,
        VIRTUAL_SCROLL_BUFFER: 20,
        MESSAGE_HEIGHT_ESTIMATE: 80,
        // Channels with at most this many messages keep the simpler render
        // path. Above it, building every row is the dominant render cost.
        VIRTUALIZE_THRESHOLD: 120,
        // Used when the container has no measurable height yet (first paint,
        // hidden tab, or a headless test document).
        FALLBACK_VIEWPORT_HEIGHT: 600,
        // Hard ceiling on mounted rows, independent of viewport height. When
        // the flex chain has no definite height, clientHeight can grow to the
        // full scroll height of the channel and mount every message. The
        // spacers preserve the full scroll footprint, so capping the slice is
        // lossless and keeps the DOM bounded on such layouts.
        MAX_MOUNTED_ROWS: 120,

        shouldVirtualize(messages, options = {}) {
            if (!this.VIRTUAL_SCROLL_ENABLED) return false;
            if (options.force === true) return true;
            if (options.force === false) return false;
            const count = Array.isArray(messages)
                ? messages.length
                : (Number(messages) || 0);
            const threshold = Number(options.threshold) > 0
                ? Number(options.threshold)
                : this.VIRTUALIZE_THRESHOLD;
            return count > threshold;
        },

        /**
         * Pure window calculation: which slice of `totalCount` rows should be
         * in the DOM for the given viewport. Kept free of DOM access so it can
         * be exercised directly by perf tests and by the scroll handler.
         */
        computeWindow(totalCount, viewport = {}, options = {}) {
            const count = Math.max(0, Number(totalCount) || 0);
            const estimate = Math.max(1, Number(options.estimate) || this.MESSAGE_HEIGHT_ESTIMATE);
            const buffer = Math.max(0, Number(options.buffer) === 0
                ? 0
                : (Number(options.buffer) || this.VIRTUAL_SCROLL_BUFFER));
            const fallbackHeight = Number(options.fallbackViewportHeight) || this.FALLBACK_VIEWPORT_HEIGHT;
            const scrollTop = Math.max(0, Number(viewport.scrollTop) || 0);
            const clientHeight = Math.max(0, Number(viewport.clientHeight) || 0);
            const viewportHeight = clientHeight > 0 ? clientHeight : fallbackHeight;

            let start = Math.floor(scrollTop / estimate) - buffer;
            let end = Math.ceil((scrollTop + viewportHeight) / estimate) + buffer;
            if (start < 0) start = 0;
            if (start > count) start = count;
            if (end > count) end = count;
            if (end < start) end = start;

            // The viewport can be arbitrarily tall (or the buffer large): the
            // cap still wins so mounted rows never grow without bound. Pad
            // bottom grows to account for the rows pushed off-screen.
            const maxMounted = Number(options.maxMounted) > 0
                ? Number(options.maxMounted)
                : this.MAX_MOUNTED_ROWS;
            if (end - start > maxMounted) end = start + maxMounted;
            if (end > count) {
                end = count;
                start = Math.max(0, end - maxMounted);
            }

            return {
                startIndex: start,
                endIndex: end,
                padTop: start * estimate,
                padBottom: (count - end) * estimate,
                renderCount: end - start,
                estimate,
                buffer,
                maxMounted,
            };
        },

        /** Read the scroll metrics we care about off a container element. */
        measure(container) {
            return {
                scrollTop: (container && Number(container.scrollTop)) || 0,
                clientHeight: (container && Number(container.clientHeight)) || 0,
            };
        },

        captureScroll(container) {
            return (container && Number(container.scrollTop)) || 0;
        },

        restoreScroll(container, position) {
            if (!container) return;
            // Assigning scrollTop is enough in a browser; some DOM shims need
            // it to happen after the new nodes are attached, which is exactly
            // when this method is called.
            container.scrollTop = Math.max(0, Number(position) || 0);
        },

        _makeSpacer(position, height, estimate) {
            const spacer = document.createElement('div');
            spacer.className = `virtual-spacer virtual-spacer-${position}`;
            spacer.setAttribute('aria-hidden', 'true');
            spacer.style.height = `${Math.max(0, height)}px`;
            // Avoid the spacer participating in focus navigation or layout
            // measurement of the message rows themselves.
            spacer.dataset.virtualSpacer = position;
            spacer.dataset.estimate = String(estimate);
            return spacer;
        },

        /**
         * Build the visible window into `list` and remember everything the
         * scroll handler needs to update it later. `createElement` must have
         * the (message, messages, globalIndex, handlers) signature shared by
         * MessageRenderer and MessageUI.
         */
        renderWindow(list, messages, createElement, viewport = {}, options = {}) {
            const all = Array.isArray(messages) ? messages : [];
            const container = options.container
                || (list && (list.closest ? list.closest('.messages-container') : null))
                || (list && list.parentElement)
                || null;
            const priorScroll = this.captureScroll(container);

            const window = this.computeWindow(all.length, viewport, options);
            const fragment = document.createDocumentFragment();
            fragment.appendChild(this._makeSpacer('top', window.padTop, window.estimate));

            // Scroll-driven swaps can reuse the rows that stay inside the
            // window: shifting the slice by one row used to rebuild every
            // mounted row even though all but one were unchanged. A reused row
            // keeps its exact node, listeners and media state. Repaints do not
            // opt in (they may have changed message content in place).
            const reusable = options.reuseNodes === true && list ? new Map() : null;
            if (reusable) {
                list.querySelectorAll('.message').forEach((node) => {
                    const id = node.dataset ? node.dataset.messageId : null;
                    if (id != null && id !== '') reusable.set(String(id), node);
                });
            }
            let reused = 0;

            const lastReadIndex = Number(options.lastReadIndex) >= 0 ? Number(options.lastReadIndex) : -1;
            let dividerInserted = false;
            for (let i = window.startIndex; i < window.endIndex; i += 1) {
                if (!dividerInserted && lastReadIndex >= 0 && i > lastReadIndex) {
                    const divider = document.createElement('div');
                    divider.className = 'last-read-divider';
                    divider.setAttribute('role', 'separator');
                    divider.setAttribute('aria-label', 'New messages');
                    divider.innerHTML = '<span class="last-read-label">— New —</span>';
                    fragment.appendChild(divider);
                    dividerInserted = true;
                }
                let el = null;
                if (reusable) {
                    const message = all[i];
                    const key = message && message.id != null ? String(message.id) : '';
                    if (key && reusable.has(key)) {
                        el = reusable.get(key);
                        reusable.delete(key);
                        reused += 1;
                    }
                }
                if (!el) el = createElement(all[i], all, i, options.handlers);
                if (el) fragment.appendChild(el);
            }
            fragment.appendChild(this._makeSpacer('bottom', window.padBottom, window.estimate));

            list.innerHTML = '';
            list.appendChild(fragment);
            this.restoreScroll(container, priorScroll);

            list._virtual = {
                container,
                messages: all,
                createElement,
                options: Object.assign({}, options, { container }),
                window,
                channelId: options.channelId,
            };
            return Object.assign({}, window, { scrollRestored: priorScroll, reused });
        },

        /**
         * Called from the coalesced scroll handler. Returns `{changed:false}`
         * unless the visible slice moved, so ordinary scrolling stays cheap.
         */
        updateFromList(list) {
            const context = list && list._virtual;
            if (!context || !list.isConnected) return { changed: false };
            const container = context.container || list.parentElement;
            // Measure the viewport once per scroll frame. Both the window math
            // and the swap below need the same scrollTop/clientHeight, and
            // neither call writes to the DOM before the other reads it, so a
            // second measure() was a redundant pair of layout reads on every
            // real swap. (BoundedList already threads one viewport through.)
            const viewport = this.measure(container);
            const next = this.computeWindow(
                context.messages.length,
                viewport,
                context.options,
            );
            const prev = context.window;
            if (!prev || (prev.startIndex === next.startIndex && prev.endIndex === next.endIndex)) {
                return { changed: false, window: next };
            }
            const result = this.renderWindow(
                list,
                context.messages,
                context.createElement,
                viewport,
                Object.assign({}, context.options, { reuseNodes: true }),
            );
            return Object.assign({ changed: true }, result);
        },

        /**
         * Bring a message id into the mounted window so a jump can find it.
         *
         * Long channels mount only the visible slice (plus buffer), but the
         * shared jump helper -- pinned messages, search results, reply links,
         * bookmarks, deep links, reminders, notifications -- runs its
         * querySelector against the DOM. A target outside the slice could
         * therefore never be found, so every jump to an older message ended in
         * the not-found notice after a retry. Resolve the id against the
         * channel array and rebuild the window anchored at the row's estimated
         * offset: the slice math then guarantees the row is inside
         * [start, end) even when the row cap or the end of the list clamps it,
         * and the caller's scrollIntoView centers it on its real height.
         *
         * Returns the computed window (with the target index) or null when the
         * list is not windowed or the id is not in the loaded channel, so
         * callers keep their existing miss path.
         */
        revealMessage(list, messageId) {
            const context = list && list._virtual;
            if (!context || messageId == null) return null;
            const all = Array.isArray(context.messages) ? context.messages : [];
            const target = String(messageId);
            let index = -1;
            for (let i = 0; i < all.length; i += 1) {
                if (String(all[i] && all[i].id) === target) { index = i; break; }
            }
            if (index < 0) return null;
            const container = context.container || (list.parentElement || null);
            if (!container) return null;
            const viewport = this.measure(container);
            const estimate = Number(context.window && context.window.estimate)
                || this.MESSAGE_HEIGHT_ESTIMATE;
            const anchored = Math.max(0, index * estimate);
            container.scrollTop = anchored;
            viewport.scrollTop = anchored;
            const result = this.renderWindow(
                list,
                all,
                context.createElement,
                viewport,
                Object.assign({}, context.options, { reuseNodes: true }),
            );
            return Object.assign({ index }, result);
        },

        /** Drop any virtual context (used when a channel is torn down). */
        clear(list) {
            if (list && list._virtual) delete list._virtual;
        },
    };

    root.MessageVirtualList = MessageVirtualList;
})(typeof window !== 'undefined' ? window : globalThis);
