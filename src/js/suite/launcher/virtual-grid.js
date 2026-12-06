// Windowed rendering for large launcher grids.
//
// Some launcher lists (notably the artifact/document libraries) are unbounded:
// a single render used to build one card element per item, so a library of a
// few thousand documents meant a few thousand DOM nodes plus their layout and
// paint cost. This module mounts only the rows near the visible window and
// brackets them with spacers that preserve the full scroll height, keeping the
// mounted node count constant no matter how large the backing list grows.

import { isNavigable } from '../shared/roving-tabindex.js';

export const DEFAULT_MAX_NODES = 60;
export const DEFAULT_OVERSCAN = 3;
export const DEFAULT_ROW_HEIGHT = 132;

/**
 * Keep exactly one mounted option in the tab order across window swaps.
 * `selected` is an absolute index: when its row is mounted and navigable it
 * wins, otherwise the first navigable mounted option does. Focus is never
 * moved here, so a combobox owner keeps focus in its input.
 */
function applyOptionTabStop(nodes, selected) {
    const mounted = Array.from(nodes).filter(
        (node) => node && node.getAttribute && node.getAttribute('role') === 'option',
    );
    if (!mounted.length) return -1;
    const navigable = mounted.filter(isNavigable);
    if (!navigable.length) {
        mounted.forEach((node) => node.setAttribute('tabindex', '-1'));
        return -1;
    }
    const target = navigable.find(
        (node) => Number(node.dataset.virtualIndex) === selected,
    ) || navigable[0];
    mounted.forEach((node) => node.setAttribute('tabindex', node === target ? '0' : '-1'));
    return Number(target.dataset.virtualIndex);
}

/**
 * Pure window math. Given the list size and the viewport geometry, return the
 * slice of items that should be mounted plus the spacer heights that keep the
 * scrollable content the same total height as the full list.
 *
 * @returns {{startIndex: number, endIndex: number, topPad: number, bottomPad: number,
 *            totalRows: number, startRow: number, endRow: number, columns: number, rowHeight: number}}
 */
export function computeWindow({
    itemCount = 0,
    columns = 1,
    rowHeight = DEFAULT_ROW_HEIGHT,
    viewportHeight = 800,
    scrollTop = 0,
    overscan = DEFAULT_OVERSCAN,
    maxNodes = DEFAULT_MAX_NODES,
} = {}) {
    const col = Math.max(1, Math.floor(Number(columns) || 1));
    const rowH = Math.max(1, Number(rowHeight) || DEFAULT_ROW_HEIGHT);
    const count = Math.max(0, Math.floor(Number(itemCount) || 0));
    const os = Math.max(0, Math.floor(Number(overscan) || 0));
    const cap = Math.max(col, Math.floor(Number(maxNodes) || DEFAULT_MAX_NODES));
    const totalRows = Math.ceil(count / col);
    const empty = { startIndex: 0, endIndex: 0, topPad: 0, bottomPad: 0, totalRows: 0, startRow: 0, endRow: 0, columns: col, rowHeight: rowH };
    if (totalRows === 0) return empty;

    const firstVisibleRow = Math.floor(Math.max(0, Number(scrollTop) || 0) / rowH);
    const visibleRows = Math.ceil(Math.max(1, Number(viewportHeight) || 800) / rowH);
    const maxRows = Math.max(1, Math.floor(cap / col));
    const rowsWanted = Math.min(visibleRows + os * 2, maxRows);

    let startRow = Math.max(0, firstVisibleRow - os);
    const endRow = Math.min(totalRows, startRow + rowsWanted);
    if (endRow - startRow < rowsWanted) startRow = Math.max(0, endRow - rowsWanted);

    const startIndex = startRow * col;
    const endIndex = Math.min(count, endRow * col);
    return {
        startIndex,
        endIndex,
        topPad: startRow * rowH,
        bottomPad: Math.max(0, (totalRows - endRow) * rowH),
        totalRows,
        startRow,
        endRow,
        columns: col,
        rowHeight: rowH,
    };
}

/**
 * Pure `block: 'nearest'` scroll math for a selected absolute item index.
 * Works from row geometry alone so a selection whose row is not mounted yet
 * can still be revealed on the next window swap. DOM-free and deterministic
 * for scalar selection regression tests.
 */
export function computeScrollForIndex({
    index = 0,
    itemCount = 0,
    columns = 1,
    rowHeight = DEFAULT_ROW_HEIGHT,
    viewportHeight = 800,
    scrollTop = 0,
} = {}) {
    const col = Math.max(1, Math.floor(Number(columns) || 1));
    const rowH = Math.max(1, Number(rowHeight) || DEFAULT_ROW_HEIGHT);
    const count = Math.max(0, Math.floor(Number(itemCount) || 0));
    const height = Math.max(1, Number(viewportHeight) || 800);
    const current = Math.max(0, Number(scrollTop) || 0);
    if (count === 0) return current;
    const idx = Math.max(0, Math.min(count - 1, Math.floor(Number(index) || 0)));
    const rowTop = Math.floor(idx / col) * rowH;
    const rowBottom = rowTop + rowH;
    if (rowTop < current) return rowTop;
    if (rowBottom > current + height) return rowBottom - height;
    return current;
}

/**
 * Mount a windowed list into `viewport`. Only the items in the current window
 * are built as real DOM nodes; top/bottom spacer elements hold the layout open.
 *
 * @param {HTMLElement} viewport
 * @param {Array} items
 * @param {(item: any, index: number) => HTMLElement} renderItem
 * @param {object} [options] injectable geometry (`viewportHeight`, `getScrollTop`,
 *   `scrollTarget`) keeps this deterministic in unit tests.
 * @returns {{render: Function, refresh: Function, mountedCount: number, window: object, destroy: Function}}
 */
export function mountVirtualList(viewport, items, renderItem, options = {}) {
    const list = Array.isArray(items) ? items : [];
    const {
        columns = 1,
        rowHeight = DEFAULT_ROW_HEIGHT,
        overscan = DEFAULT_OVERSCAN,
        maxNodes = DEFAULT_MAX_NODES,
        viewportHeight = null,
        getScrollTop = null,
        setScrollTop = null,
        scrollTarget = null,
        renderOnMount = true,
    } = options;

    const spacerTop = document.createElement('div');
    spacerTop.className = 'plexisuite-virtual-spacer plexisuite-virtual-spacer-top';
    spacerTop.setAttribute('aria-hidden', 'true');
    const content = document.createElement('div');
    content.className = 'plexisuite-virtual-content';
    const spacerBottom = document.createElement('div');
    spacerBottom.className = 'plexisuite-virtual-spacer plexisuite-virtual-spacer-bottom';
    spacerBottom.setAttribute('aria-hidden', 'true');
    viewport.replaceChildren(spacerTop, content, spacerBottom);

    const readScrollTop = () => {
        if (typeof getScrollTop === 'function') return Math.max(0, Number(getScrollTop()) || 0);
        return Math.max(0, Number(viewport.scrollTop) || 0);
    };
    const readHeight = () => {
        if (viewportHeight != null) return Math.max(1, Number(viewportHeight) || 1);
        return Math.max(1, Number(viewport.clientHeight || viewport.offsetHeight) || 800);
    };
    const geometry = () => ({
        itemCount: list.length,
        columns,
        rowHeight,
        overscan,
        maxNodes,
        viewportHeight: readHeight(),
        scrollTop: readScrollTop(),
    });

    let lastKey = null;
    const clampIndex = (index) => Math.max(0, Math.min(
        list.length > 0 ? list.length - 1 : 0,
        Math.floor(Number(index) || 0),
    ));
    let selectedIndex = clampIndex(options.selectedIndex);
    function render() {
        const win = computeWindow(geometry());
        const key = `${win.startIndex}:${win.endIndex}:${win.topPad}`;
        if (key === lastKey) return;
        lastKey = key;
        spacerTop.style.height = `${win.topPad}px`;
        spacerBottom.style.height = `${win.bottomPad}px`;
        const frag = document.createDocumentFragment();
        for (let i = win.startIndex; i < win.endIndex; i += 1) {
            const node = renderItem(list[i], i);
            // Windowed options must announce their absolute position because
            // only the visible slice is ever mounted.
            if (node && node.getAttribute && node.getAttribute('role') === 'option') {
                node.dataset.virtualIndex = String(i);
                node.setAttribute('aria-setsize', String(list.length));
                node.setAttribute('aria-posinset', String(i + 1));
            }
            frag.appendChild(node);
        }
        content.replaceChildren(frag);
        // Re-establish the single tab stop on every swap: newly mounted rows
        // have no tab attributes, and a selected row scrolling into the window
        // must remain the one keyboard-reachable option.
        applyOptionTabStop(content.children, selectedIndex);
    }

    const target = scrollTarget || viewport;
    let scheduled = false;
    const onScroll = () => {
        if (scheduled) return;
        scheduled = true;
        const raf = (typeof window !== 'undefined' && window.requestAnimationFrame)
            ? window.requestAnimationFrame.bind(window)
            : (cb) => setTimeout(cb, 0);
        raf(() => { scheduled = false; render(); });
    };
    target.addEventListener('scroll', onScroll, { passive: true });
    if (renderOnMount) render();

    return {
        render,
        refresh: render,
        get mountedCount() { return content.childElementCount; },
        get window() { return computeWindow(geometry()); },
        /**
         * Reveal the selected absolute index. A mounted row uses the native
         * `scrollIntoView({ block: 'nearest' })`; a row outside the current
         * window uses pure row math scroll so the next render mounts it. The
         * owning input keeps focus throughout.
         */
        scrollIndexIntoView(index) {
            const idx = clampIndex(index);
            selectedIndex = idx;
            const win = computeWindow(geometry());
            if (idx >= win.startIndex && idx < win.endIndex) {
                const mounted = content.children[idx - win.startIndex];
                if (mounted && typeof mounted.scrollIntoView === 'function') {
                    mounted.scrollIntoView({ block: 'nearest' });
                }
            }
            const nextTop = computeScrollForIndex({
                index: idx,
                itemCount: list.length,
                columns,
                rowHeight,
                viewportHeight: readHeight(),
                scrollTop: readScrollTop(),
            });
            if (typeof setScrollTop === 'function') setScrollTop(nextTop);
            else if (target) target.scrollTop = nextTop;
            render();
            // `render()` may have short-circuited because the window did not
            // change, so retarget the tab stop explicitly as well.
            applyOptionTabStop(content.children, selectedIndex);
            return nextTop;
        },
        /** Retarget the tab stop and reveal a row without stealing focus. */
        setSelectedIndex(index) {
            this.scrollIndexIntoView(index);
            return selectedIndex;
        },
        /** Move the selection on arrow/Home/End keys (does not call focus()). */
        handleSelectionKey(key, keyOptions = {}) {
            if (!list.length) return false;
            const cols = Math.max(1, Math.floor(Number(keyOptions.columns) || columns));
            let next;
            switch (key) {
                case 'ArrowDown': next = selectedIndex + cols; break;
                case 'ArrowUp': next = selectedIndex - cols; break;
                case 'ArrowRight': next = selectedIndex + 1; break;
                case 'ArrowLeft': next = selectedIndex - 1; break;
                case 'Home': next = 0; break;
                case 'End': next = list.length - 1; break;
                default: return false;
            }
            this.setSelectedIndex(clampIndex(next));
            return true;
        },
        destroy() {
            target.removeEventListener('scroll', onScroll);
            content.replaceChildren();
            spacerTop.remove();
            spacerBottom.remove();
        },
    };
}
