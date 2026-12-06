/**
 * Global tab-title unread total.
 *
 * Server notifications (NotificationManager.unreadCount, backed by the
 * server's total_unread feed count) and per-channel unread counts are both
 * authoritative, but they OVERLAP: every notification row points at a
 * message that also raised its channel's unread counter. Summing the two
 * double-counts every mention (audit finding: "Double badge/double sound -
 * one mention message counts twice in tab title").
 *
 * The correct combination is the MAX of the two counters:
 * - channelTotal covers ordinary channel/DM unread, and every notification
 *   backed by a visible channel message is already inside it.
 * - notifTotal alone covers mention-only traffic in muted channels, which
 *   intentionally never raises the channel counter.
 */
export function computeTotalUnread(channelCounts, notifTotal) {
    const channelTotal = Object.values(channelCounts || {}).reduce(
        (acc, count) => acc + (Number(count) || 0),
        0
    );
    const notifs = Math.max(0, Number(notifTotal) || 0);
    return Math.max(channelTotal, notifs);
}

/**
 * Coerce an API-supplied per-channel unread count to a finite, non-negative
 * integer before it is interpolated into markup.
 *
 * `AppState.unreadCounts` is assigned straight from the server's
 * `unread_counts` map (see server-unread-create.js / server-channels-menus.js),
 * so its values are untrusted. The channel renderers interpolate the count
 * into an `innerHTML` badge; a string such as `<img src=x onerror=...>` used
 * to land there as live markup because `count > 99` coerces for the comparison
 * but the false branch interpolated the raw string. Returning a number here
 * makes every downstream sink safe regardless of the response shape.
 */
export function normalizeUnreadCount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
