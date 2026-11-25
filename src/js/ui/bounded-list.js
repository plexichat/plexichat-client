/**
 * Generic windowed ("bounded") list renderer.
 *
 * A list that mounts every item forever is a DOM/memory hazard once the data
 * is server-controlled (member rosters, audit logs, pickers, ...). This helper
 * keeps a hard cap on the number of mounted rows and uses top/bottom spacers
 * so the scroll container still has roughly the height of the full list.
 *
 * Escaping stays with the caller: `createItem` returns the row (an Element or
 * an HTML string) built with the module's own sanitizers. This module never
 * interpolates item data into markup itself, so it cannot weaken an XSS guard.
 *
 * Rows are keyed by `getKey`. On a window swap the key -> node mapping is
 * reconciled: keys that leave the window are dropped, keys that stay keep
 * their exact node (and their event listeners), and no key is ever mounted
 * twice.
 */

(function (root) {
    'use strict';

    const BoundedList = {
        // Hard ceiling on mounted rows, regardless of viewport size.
        MAX_MOUNTED_ROWS: 120,
        // Default scroll footprint of one row, used for both window maths and
        // the spacer heights (so a restored scrollTop lands on the same rows).
        ROW_SCROLL_ESTIMATE: 44,
        SCROLL_BUFFER: 20,
        FALLBACK_VIEWPORT_HEIGHT: 600,

        shouldWindow(items, options = {}) {
            if (options.disabled === true) return false;
            if (options.force === true) return true;
            if (options.force === false) return false;
            const count = Array.isArray(items)
                ? items.length
                : (Number(items) || 0);
            return count > this._max(options);
        },

        _max(options) {
            const max = Number(options.maxMounted);
            return max > 0 ? max : this.MAX_MOUNTED_ROWS;
        },

        _estimate(options) {
            const estimate = Number(options.estimate);
            return estimate > 0 ? estimate : this.ROW_SCROLL_ESTIMATE;
        },

        _buffer(options) {
            const buffer = Number(options.buffer);
            return Number.isFinite(buffer) && buffer >= 0
                ? buffer
                : this.SCROLL_BUFFER;
        },

        /**
         * Pure window calculation. Kept DOM-free so perf/regression tests can
         * call it directly. The window is clamped to the list and to maxMounted.
         */
        computeWindow(totalCount, viewport = {}, options = {}) {
            const count = Math.max(0, Number(totalCount) || 0);
            const estimate = this._estimate(options);
            const buffer = this._buffer(options);
            const max = this._max(options);
            const fallback = Number(options.fallbackViewportHeight)
                || this.FALLBACK_VIEWPORT_HEIGHT;
            const scrollTop = Math.max(0, Number(viewport.scrollTop) || 0);
            const clientHeight = Math.max(0, Number(viewport.clientHeight) || 0);
            const viewportHeight = clientHeight > 0 ? clientHeight : fallback;

            let start = Math.floor(scrollTop / estimate) - buffer;
            let end = Math.ceil((scrollTop + viewportHeight) / estimate) + buffer;
            if (start < 0) start = 0;
            if (end > count) end = count;
            if (end < start) end = start;

            // The viewport can be arbitrarily tall (or the buffer large): the
            // cap still wins, so mounted nodes never grow without bound.
            if (end - start > max) end = start + max;
            if (end > count) {
                end = count;
                start = Math.max(0, end - max);
            }

            return {
                startIndex: start,
                endIndex: end,
                padTop: start * estimate,
                padBottom: (count - end) * estimate,
                renderCount: end - start,
                estimate,
                buffer,
                maxMounted: max,
            };
        },

        measure(element) {
            return {
                scrollTop: (element && Number(element.scrollTop)) || 0,
                clientHeight: (element && Number(element.clientHeight)) || 0,
            };
        },

        captureScroll(element) {
            return (element && Number(element.scrollTop)) || 0;
        },

        restoreScroll(element, position) {
            if (!element) return;
            element.scrollTop = Math.max(0, Number(position) || 0);
        },

        /**
         * Pure, DOM-free scroll math for a selected absolute index (same row
         * geometry as `computeWindow`). Implements `block: 'nearest'`: scroll
         * only when the row is outside the viewport, by the smallest amount
         * that brings it fully into view, so a keyboard selection never jumps
         * the page. Kept scalar so selection regression tests can call it
         * directly without deep-diffing DOM nodes.
         */
        computeScrollForIndex(index, viewport = {}, options = {}) {
            const count = Math.max(0, Number(options.totalCount ?? options.count) || 0);
            const idx = Math.max(0, Math.min(
                count > 0 ? count - 1 : 0,
                Math.floor(Number(index) || 0),
            ));
            const estimate = this._estimate(options);
            const fallback = Number(options.fallbackViewportHeight)
                || this.FALLBACK_VIEWPORT_HEIGHT;
            const clientHeight = Math.max(0, Number(viewport.clientHeight) || 0);
            const height = clientHeight > 0 ? clientHeight : fallback;
            const current = Math.max(0, Number(viewport.scrollTop) || 0);
            const rowTop = idx * estimate;
            const rowBottom = rowTop + estimate;
            if (rowTop < current) return rowTop;
            if (rowBottom > current + height) return rowBottom - height;
            return current;
        },

        /**
         * Reveal the row at `index` for a hover/arrow-key selection. A mounted
         * row uses the native `scrollIntoView({ block: 'nearest' })`; a row in
         * the windowed (not-yet-mounted) range uses `computeScrollForIndex` so
         * the next scroll swap brings it in. Focus stays in the owning input.
         */
        scrollIndexIntoView(container, index) {
            const state = container && container.__boundedList;
            if (!state) return false;
            const idx = Math.max(0, Math.min(
                state.items.length > 0 ? state.items.length - 1 : 0,
                Math.floor(Number(index) || 0),
            ));
            if (state.windowed && state.window
                && idx >= state.window.startIndex && idx < state.window.endIndex) {
                const mounted = [...state.nodes.values()]
                    .find((node) => Number(node.dataset.boundedIndex) === idx);
                if (mounted && typeof mounted.scrollIntoView === 'function') {
                    mounted.scrollIntoView({ block: 'nearest' });
                }
            }
            const target = this.computeScrollForIndex(
                idx,
                this.measure(state.viewportContainer),
                Object.assign({}, state.options, { totalCount: state.items.length }),
            );
            this.restoreScroll(state.viewportContainer, target);
            return target;
        },

        _spacer(position, height, estimate) {
            const spacer = document.createElement('div');
            spacer.className = `bounded-list-spacer bounded-list-spacer-${position}`;
            spacer.setAttribute('aria-hidden', 'true');
            spacer.style.height = `${Math.max(0, height)}px`;
            spacer.style.gridColumn = '1 / -1';
            spacer.style.pointerEvents = 'none';
            spacer.dataset.boundedSpacer = position;
            spacer.dataset.estimate = String(estimate);
            return spacer;
        },

        _toNode(value) {
            if (value && value.nodeType === 1) return value;
            const template = document.createElement('template');
            template.innerHTML = String(value ?? '').trim();
            return template.content.firstElementChild || document.createElement('div');
        },

        /**
         * Build (or rebuild) the list. `createItem(item, index)` must return
         * the row itself with all of the caller's escaping already applied.
         */
        render(container, items, options = {}) {
            const all = Array.isArray(items) ? items : [];
            this.dispose(container);

            const getKey = typeof options.getKey === 'function'
                ? options.getKey
                : (item, index) => String(item?.id ?? index);
            const createItem = typeof options.createItem === 'function'
                ? options.createItem
                : () => document.createElement('div');
            const viewportContainer = options.viewportContainer || container;

            if (!this.shouldWindow(all, options)) {
                // Small list: render everything exactly as the caller's full
                // render path would, just stamped with its stable key.
                const fragment = document.createDocumentFragment();
                all.forEach((item, index) => {
    const node = this._toNode(createItem(item, index));
    node.dataset.boundedKey = String(getKey(item, index));
    if (node.getAttribute && node.getAttribute('role') === 'option') {
        node.setAttribute('aria-setsize', String(all.length));
        node.setAttribute('aria-posinset', String(index + 1));
    }
    fragment.appendChild(node);
});
                container.replaceChildren(fragment);
                container.__boundedList = {
                    container,
                    viewportContainer,
                    items: all,
                    getKey,
                    createItem,
                    options,
                    windowed: false,
                    nodes: new Map(),
                    window: null,
                };
                return { windowed: false, renderCount: all.length };
            }

            const state = {
                container,
                viewportContainer,
                items: all,
                getKey,
                createItem,
                options,
                windowed: true,
                nodes: new Map(),
                window: null,
                _pending: false,
                _onScroll: null,
            };
            container.__boundedList = state;
            this._build(state, this.measure(viewportContainer));

            // Coalesce scroll bursts into at most one keyed update per tick.
            // Go through `update()` rather than calling `_build()` directly:
            // most scroll frames never move the [start,end) slice, and update()
            // short-circuits those frames so no keys are scanned and no DOM is
            // replaced. The per-frame cost is then O(window) only on an actual
            // swap, and O(1) while scrolling inside the same row band.
            const onScroll = () => {
                if (state._pending) return;
                state._pending = true;
                const run = () => {
                    state._pending = false;
                    if (container.__boundedList !== state) return;
                    this.update(container);
                };
                if (typeof globalThis.queueMicrotask === 'function') {
                    globalThis.queueMicrotask(run);
                } else {
                    run();
                }
            };
            state._onScroll = onScroll;
            viewportContainer.addEventListener('scroll', onScroll, { passive: true });

            return Object.assign({ windowed: true }, state.window);
        },

        _build(state, viewport, computedWindow) {
            const { container, viewportContainer, items, getKey, createItem, options } = state;
            const priorScroll = this.captureScroll(viewportContainer);
            // `update()` has already computed the window for this frame; reuse
            // it so a scroll swap computes the slice once instead of twice.
            const windowRegion = computedWindow
                || this.computeWindow(items.length, viewport, options);
            const nextNodes = new Map();
            const fragment = document.createDocumentFragment();
            fragment.appendChild(
                this._spacer('top', windowRegion.padTop, windowRegion.estimate),
            );

            for (let index = windowRegion.startIndex; index < windowRegion.endIndex; index += 1) {
                const item = items[index];
                const key = String(getKey(item, index));
                // Keyed reconciliation: a surviving key keeps its exact node
                // (and listeners); no key is ever mounted twice.
                let node = state.nodes.get(key);
                if (!node) {
                    node = this._toNode(createItem(item, index));
                    node.dataset.boundedKey = key;
                }
                node.dataset.boundedIndex = String(index);
// Only a window of rows is mounted: announce the absolute position in
// the full list, refreshed on every scroll swap.
if (node.getAttribute && node.getAttribute('role') === 'option') {
    node.setAttribute('aria-setsize', String(items.length));
    node.setAttribute('aria-posinset', String(index + 1));
}
nextNodes.set(key, node);
                fragment.appendChild(node);
            }

            fragment.appendChild(
                this._spacer('bottom', windowRegion.padBottom, windowRegion.estimate),
            );
            state.nodes = nextNodes;
            container.replaceChildren(fragment);
            this.restoreScroll(viewportContainer, priorScroll);
            state.window = windowRegion;
            return windowRegion;
        },

        /** Called by a scroll handler. No DOM work unless the slice moved. */
        update(container) {
            const state = container && container.__boundedList;
            if (!state || !state.windowed) return { changed: false };
            const viewport = this.measure(state.viewportContainer);
            const next = this.computeWindow(state.items.length, viewport, state.options);
            const previous = state.window;
            if (previous
                && previous.startIndex === next.startIndex
                && previous.endIndex === next.endIndex) {
                // No slice move: no key lookups, no node churn, no DOM write.
                return { changed: false, window: next };
            }
            const updated = this._build(state, viewport, next);
            return Object.assign({ changed: true }, updated);
        },

        /** Drop the scroll listener and bookkeeping for this container. */
        dispose(container) {
            const state = container && container.__boundedList;
            if (!state) return;
            if (state._onScroll) {
                state.viewportContainer.removeEventListener('scroll', state._onScroll);
            }
            if (container.__boundedList === state) delete container.__boundedList;
        },
    };

    root.BoundedList = BoundedList;
})(typeof window !== 'undefined' ? window : globalThis);
