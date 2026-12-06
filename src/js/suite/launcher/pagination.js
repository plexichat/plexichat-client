// Client-side pagination and infinite scroll for launcher item lists.
//
// The domain loaders already paginate on the server via offset/limit. This
// layer additionally bounds how many of the in-memory (filtered) items are
// rendered at once, so a large vault never mounts thousands of cards.

export const DEFAULT_PAGE_SIZE = 24;

/**
 * Slice a list into a page. Page indices are zero-based and clamped.
 *
 * @returns {{items: Array, page: number, pageCount: number, total: number, start: number, end: number}}
 */
export function paginate(items, page = 0, perPage = DEFAULT_PAGE_SIZE) {
    const list = Array.isArray(items) ? items : [];
    const size = Math.max(1, Math.floor(Number(perPage) || DEFAULT_PAGE_SIZE));
    const pageCount = Math.max(1, Math.ceil(list.length / size));
    const current = Math.min(Math.max(0, Math.floor(Number(page) || 0)), pageCount - 1);
    const start = current * size;
    const end = Math.min(start + size, list.length);
    return { items: list.slice(start, end), page: current, pageCount, total: list.length, start, end };
}

export const PAGINATION_ANNOUNCER_ID = 'plexisuite-page-announcer';

/**
 * Find or create the single, persistent polite region for page announcements.
 * renderPagination() is called again on every page change and the launcher
 * repaints its host with innerHTML = '', destroying any live region created
 * inside that nav. A region that already has text when it is inserted is not
 * announced, so this one lives on document.body and survives the repaint.
 */
export function ensurePaginationLiveRegion(doc = document) {
    if (!doc || typeof doc.getElementById !== 'function' || !doc.body) return null;
    let region = doc.getElementById(PAGINATION_ANNOUNCER_ID);
    if (region) return region;
    region = doc.createElement('div');
    region.id = PAGINATION_ANNOUNCER_ID;
    region.className = 'suite-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    doc.body.appendChild(region);
    return region;
}

/** Announce a page change once; identical copy is never re-announced. */
export function announcePageChange(page, pageCount, doc = document) {
    const region = ensurePaginationLiveRegion(doc);
    if (!region) return false;
    const message = `Page ${page + 1} of ${pageCount}`;
    if (region.textContent !== message) region.textContent = message;
    return true;
}

/**
 * Render Prev/Next page controls plus a page indicator. Buttons carry
 * `data-page` and are disabled at the bounds. The current page carries
 * `aria-current="page"`; changes go to one persistent polite live region.
 *
 * @param {{page?: number, pageCount?: number, onPage?: (page: number) => void}} [options]
 * @returns {HTMLElement}
 */
export function renderPagination({ page = 0, pageCount = 1, onPage } = {}) {
    const nav = document.createElement('nav');
    nav.className = 'plexisuite-pagination';
    nav.setAttribute('aria-label', 'Item list pages');

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'plexisuite-page-btn';
    prev.dataset.page = String(page - 1);
    prev.textContent = 'Previous';
    prev.disabled = page <= 0;
    prev.addEventListener('click', () => onPage?.(page - 1));
    nav.appendChild(prev);

    const label = document.createElement('span');
    label.className = 'plexisuite-page-label';
    // This nav is rebuilt on every page change. A live region born with its
    // text already in place is not announced, so aria-current marks the page
    // here and announcePageChange() updates the one persistent region.
    label.setAttribute('aria-current', 'page');
    label.textContent = `Page ${page + 1} of ${pageCount}`;
    nav.appendChild(label);
    announcePageChange(page, pageCount, document);

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'plexisuite-page-btn';
    next.dataset.page = String(page + 1);
    next.textContent = 'Next';
    next.disabled = page >= pageCount - 1;
    next.addEventListener('click', () => onPage?.(page + 1));
    nav.appendChild(next);
    return nav;
}

/** A sentinel element observed to load the next page as it scrolls into view. */
export function createScrollSentinel() {
    const sentinel = document.createElement('div');
    sentinel.className = 'plexisuite-scroll-sentinel';
    sentinel.setAttribute('aria-hidden', 'true');
    return sentinel;
}

/**
 * Observe a sentinel and call `onLoadNext` when it becomes visible. Injectable
 * observer for tests; without IntersectionObserver the sentinel is clickable
 * so "load more" still works.
 *
 * @returns {Function} cleanup
 */
export function attachInfiniteScroll(sentinel, onLoadNext, { Observer, root = null, rootMargin = '240px' } = {}) {
    if (!sentinel) return () => {};
    const ObserverCtor = Observer || (typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null);
    if (!ObserverCtor) {
        sentinel.classList.add('is-clickable');
        const click = () => onLoadNext?.();
        sentinel.addEventListener('click', click);
        return () => sentinel.removeEventListener('click', click);
    }
    const observer = new ObserverCtor((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadNext?.();
    }, { root, rootMargin });
    observer.observe(sentinel);
    return () => observer.disconnect();
}
