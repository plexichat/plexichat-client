/**
 * SPA view titles - WCAG 2.4.2 Page Titled.
 *
 * The chat shell is one document. Selecting a server/channel pushes a history
 * entry and repaints the #content-title h1, but document.title stayed the
 * generic "Plexichat" (or the unread counter's "(n) Plexichat") for every
 * view, so a tab, bookmark, history entry or screen-reader window list could
 * not tell two conversations apart. Keep the unread total here and compose it
 * with the visible view name, so the unread badge code and the routing code
 * never clobber each other's half of the title.
 *
 * @module app/view-title
 */

export const APP_TITLE = 'Plexichat';

/** Longest view label kept in the title before it is ellipsised. */
export const VIEW_TITLE_LABEL_LIMIT = 80;

let unreadTotal = 0;

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

function normalizeLabel(value) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (text.length <= VIEW_TITLE_LABEL_LIMIT) return text;
    return `${text.slice(0, VIEW_TITLE_LABEL_LIMIT - 1).trimEnd()}\u2026`;
}

function normalizeUnread(value) {
    const count = Number(value);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

/** Compose "(n) <view> - Plexichat" from the two independently owned halves. */
export function composeViewTitle({ label = '', unread = unreadTotal } = {}) {
    const name = normalizeLabel(label);
    const count = normalizeUnread(unread);
    const prefix = count > 0 ? `(${count}) ` : '';
    return name ? `${prefix}${name} - ${APP_TITLE}` : `${prefix}${APP_TITLE}`;
}

/**
 * Mirror the active view into document.title.
 *
 * The view name comes from the visible h1, so the tab title can never disagree
 * with the page; the unread total is remembered between calls because a route
 * change must not drop the counter prefix.
 *
 * @returns {string} the title now in effect
 */
export function syncViewTitle(documentRef = currentDocument(), { unread = unreadTotal } = {}) {
    unreadTotal = normalizeUnread(unread);
    const heading = documentRef && typeof documentRef.getElementById === 'function'
        ? documentRef.getElementById('content-title')
        : null;
    const next = composeViewTitle({ label: heading?.textContent, unread: unreadTotal });
    if (documentRef && typeof documentRef === 'object' && documentRef.title !== next) {
        documentRef.title = next;
    }
    return next;
}
