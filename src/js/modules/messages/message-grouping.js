/**
 * Message Grouping Module
 *
 * Pure rules for collapsing consecutive messages from the same author into a
 * compact continuation row (Slack-style grouping). Shared by both render
 * paths (message-renderer.js and message-ui.js) so the initial paint, the
 * incremental append and the patch signature can never disagree about
 * whether a row continues the group above it.
 */

import { normalizeTimestampMs } from '../../ui/format.js';

/** Same-author messages further apart than this start a new group. */
export const COMPACT_THRESHOLD_MS = 5 * 60 * 1000;

/**
 * Whether a row always paints its own header, and therefore ends any group.
 *
 * Replies, service events and tombstones are full rows with their own author
 * header (plus a reply reference, system note or tombstone body). The next
 * message must not collapse under them: a compact row hides its header, so it
 * would read as a continuation of the reply/system/deleted row instead of the
 * author's ordinary message group.
 *
 * @param {Object} message
 * @returns {boolean}
 */
export function breaksMessageGroup(message) {
    if (!message) return true;
    if (message.reply_to_id) return true;
    if (message.deleted === true) return true;
    if (message.metadata?.automod_removed === true) return true;
    if (message.metadata?.system === true) return true;
    if (String(message.message_type || '').toLowerCase() === 'system') return true;
    return String(message.author_id) === '0';
}

/**
 * Whether messages[index] may render as a compact continuation of the row
 * before it. Callers still apply the compact-messages setting; this is only
 * the grouping rule itself.
 *
 * @param {Array} messages channel message list, oldest first
 * @param {number} index position of the candidate row
 * @returns {boolean}
 */
export function shouldCompactMessage(messages, index) {
    if (!Array.isArray(messages) || index <= 0 || index >= messages.length) return false;
    const current = messages[index];
    const prev = messages[index - 1];
    if (!current || !prev) return false;
    if (breaksMessageGroup(current) || breaksMessageGroup(prev)) return false;
    const timeDiff = Math.abs(normalizeTimestampMs(current.created_at) - normalizeTimestampMs(prev.created_at));
    return String(current.author_id) === String(prev.author_id)
        && timeDiff < COMPACT_THRESHOLD_MS;
}

/**
 * Whether messages[index] is the last row of its compact group: it renders
 * compact itself, and the next row does not continue the group. This is the
 * logical equivalent of the old `:not(:has(+ .message-compact))` rule, which
 * forced a sibling :has() scan for every row in the (hot) message list on
 * every style recalculation. Renderers stamp the resulting
 * `message-compact-group-last` class instead; no selector has to look ahead.
 *
 * @param {Array} messages channel message list, oldest first
 * @param {number} index position of the candidate row
 * @returns {boolean}
 */
export function isCompactGroupLast(messages, index) {
    return shouldCompactMessage(messages, index) && !shouldCompactMessage(messages, index + 1);
}

function stampCompactRow(el) {
    if (!el?.classList?.contains('message-compact')) return;
    const next = el.nextElementSibling;
    el.classList.toggle(
        'message-compact-group-last',
        !(next?.classList?.contains('message-compact')),
    );
}

/**
 * Re-stamp one row (and the row before it, whose following sibling may have
 * just changed) after an append, replace or removal in the list.
 *
 * @param {Element} el row that was inserted, replaced or removed-adjacent
 */
export function stampCompactGroupLastRow(el) {
    if (!el) return;
    stampCompactRow(el.previousElementSibling);
    stampCompactRow(el);
}

/**
 * Re-stamp every compact row in a container after a full-list render, using
 * DOM adjacency so dividers/spacers between rows keep the exact spacing the
 * old :has() rule produced.
 *
 * @param {Element|DocumentFragment} container list element or fragment
 */
export function stampCompactGroupLast(container) {
    if (!container?.children) return;
    for (let i = 0; i < container.children.length; i += 1) {
        stampCompactRow(container.children[i]);
    }
}
