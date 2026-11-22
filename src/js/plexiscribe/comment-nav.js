/**
 * Comment anchors and keyboard navigation for PlexiScribe's comment sidebar.
 *
 * The pure helpers index threads by their stable document block id, while the
 * DOM helpers paint persistent in-document markers and give the sidebar a
 * roving-tabindex navigation model (Up/Down/Home/End plus action shortcuts).
 * Kept dependency-free so the indexing logic is testable under bare Node.
 */

/** Map every anchored comment by its block id. Pure. */
export function anchorIndex(comments) {
    const index = Object.create(null);
    (Array.isArray(comments) ? comments : []).forEach((comment) => {
        if (!comment || comment.block_id == null) return;
        const key = String(comment.block_id);
        if (!index[key]) index[key] = [];
        index[key].push(comment);
    });
    return index;
}

/** Number of unresolved (open) threads. Pure. */
export function openCount(comments) {
    return (Array.isArray(comments) ? comments : []).filter((c) => c && !c.resolved).length;
}

/** Filter threads for the sidebar: 'open' hides resolved threads. Pure. */
export function visibleThreads(comments, filter) {
    const all = Array.isArray(comments) ? comments : [];
    const list = filter === 'open' ? all.filter((c) => c && !c.resolved) : all;
    return list.slice().reverse();
}

/** Remove all comment markers/anchor state painted by renderAnchors. */
export function clearAnchors(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('mark.plexiscribe-comment-marker').forEach((marker) => marker.remove());
    root.querySelectorAll('[data-block-id]').forEach((block) => {
        block.classList.remove('plexiscribe-has-comments', 'plexiscribe-anchor-active');
        block.removeAttribute('data-comment-ids');
        block.removeAttribute('data-comment-count');
    });
}

/**
 * Paint an inline marker on every block that carries one or more threads.
 * Returns the number of anchored blocks.
 */
export function renderAnchors(root, comments) {
    if (!root || typeof root.querySelectorAll !== 'function') return 0;
    clearAnchors(root);
    const index = anchorIndex(comments);
    let anchored = 0;
    root.querySelectorAll('[data-block-id]').forEach((block) => {
        const id = String(block.getAttribute('data-block-id'));
        const threads = index[id];
        if (!threads || !threads.length) return;
        anchored++;
        const open = threads.filter((c) => !c.resolved).length;
        block.classList.add('plexiscribe-has-comments');
        block.setAttribute('data-comment-count', String(threads.length));
        block.setAttribute('data-comment-ids', threads.map((c) => String(c.id)).join(','));
        const marker = document.createElement('mark');
        marker.className = 'plexiscribe-comment-marker' + (open ? ' open' : ' resolved');
        marker.setAttribute('data-anchor-ids', threads.map((c) => String(c.id)).join(','));
        marker.setAttribute('aria-hidden', 'true');
        marker.textContent = String(threads.length);
        block.insertBefore(marker, block.firstChild);
    });
    return anchored;
}

/** Highlight the marker whose thread owns `commentId`. */
export function setActiveAnchor(root, commentId) {
    if (!root || typeof root.querySelectorAll !== 'function') return false;
    root.querySelectorAll('.plexiscribe-anchor-active').forEach((el) => el.classList.remove('plexiscribe-anchor-active'));
    if (commentId == null) return false;
    const needle = String(commentId);
    const markers = root.querySelectorAll('.plexiscribe-comment-marker[data-anchor-ids]');
    for (const marker of markers) {
        const ids = String(marker.getAttribute('data-anchor-ids') || '').split(',');
        if (ids.indexOf(needle) !== -1 && marker.parentElement) {
            marker.parentElement.classList.add('plexiscribe-anchor-active');
            return true;
        }
    }
    return false;
}

/**
 * Wire roving-tabindex keyboard navigation across the thread rows in `list`.
 * Each direct `[data-comment-id]` row becomes a focusable item; keys dispatch
 * the matching handler with that thread's id. Returns a cleanup function.
 */
export function wireThreadKeyboardNav(list, handlers = {}) {
    if (!list || typeof list.querySelectorAll !== 'function') return () => {};
    const rows = Array.from(list.querySelectorAll('[data-comment-id]'));
    if (!rows.length) return () => {};
    const ids = rows.map((row) => String(row.getAttribute('data-comment-id')));
    let active = 0;
    rows.forEach((row, i) => {
        row.setAttribute('role', 'group');
        row.tabIndex = i === 0 ? 0 : -1;
    });

    function focusAt(index) {
        if (!rows.length) return;
        active = (index + rows.length) % rows.length;
        rows.forEach((row, i) => { row.tabIndex = i === active ? 0 : -1; });
        rows[active].focus();
        if (typeof handlers.onFocus === 'function') handlers.onFocus(ids[active], rows[active]);
    }

    function onKeydown(event) {
        const row = event.target.closest && event.target.closest('[data-comment-id]');
        if (!row || !list.contains(row)) return;
        const i = rows.indexOf(row);
        let handled = true;
        if (event.key === 'ArrowDown' || event.key === 'j') focusAt(i + 1);
        else if (event.key === 'ArrowUp' || event.key === 'k') focusAt(i - 1);
        else if (event.key === 'Home') focusAt(0);
        else if (event.key === 'End') focusAt(rows.length - 1);
        else if (event.key === 'Enter' || event.key === 'r') {
            if (typeof handlers.onReply === 'function') handlers.onReply(ids[i], rows[i]);
        } else if (event.key === 's') {
            if (typeof handlers.onResolve === 'function') handlers.onResolve(ids[i], rows[i]);
        } else if (event.key === 'j'.toUpperCase() || event.key === 'g') {
            if (typeof handlers.onJump === 'function') handlers.onJump(ids[i], rows[i]);
        } else {
            handled = false;
        }
        if (handled && event.preventDefault) event.preventDefault();
    }

    list.addEventListener('keydown', onKeydown);
    rows[0].addEventListener('focus', function firstFocus() {
        if (typeof handlers.onFocus === 'function') handlers.onFocus(ids[0], rows[0]);
        rows[0].removeEventListener('focus', firstFocus);
    });

    return () => list.removeEventListener('keydown', onKeydown);
}
