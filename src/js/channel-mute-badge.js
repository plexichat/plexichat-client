/**
 * Per-channel timed-mute badge helpers for channel rows.
 *
 * Pure, dependency-light helpers (numbers in, strings out) so the badge
 * logic can be unit-tested with plain object stubs — no DOM needed.
 * The server stamps `notification_muted` / `notification_muted_until`
 * (ms since epoch; null = indefinite) on channel payloads; an expired
 * timed mute is not effective.
 */

import { escapeHtml } from './ui/sanitize.js';
import { getDateTimeFormatter } from './ui/format.js';

// The row badge used to call Date#toLocaleTimeString([], {hour, minute}) for
// every muted channel, and each such call constructs a fresh
// Intl.DateTimeFormat. The channel sidebar re-renders on every gateway update,
// so a server with many timed mutes repeated that constructor work on each
// pass. The label is a pure function of the instant plus the runtime locale,
// so reuse the shared bounded formatter cache in ui/format.js: only the
// immutable formatter is shared, each row still passes its own timestamp to
// .format(), and no formatted string is cached. The option bag is the exact
// fill-in toLocaleTimeString applied, keeping the title byte-identical.
const MUTE_TIME_FORMAT_KIND = 'channel-mute-until';
const MUTE_TIME_FORMAT_OPTIONS = Object.freeze({ hour: 'numeric', minute: '2-digit' });

/** Short remaining-time label for a timed mute, e.g. "15m", "1h 5m", "24h". */
export function formatChannelMuteRemaining(mutedUntil, now = Date.now()) {
    const until = Number(mutedUntil);
    if (!Number.isFinite(until) || until <= 0) return '';
    const remainingMs = until - Number(now);
    if (remainingMs <= 0) return '';
    const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
    if (totalMinutes < 60) return `${totalMinutes}m`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

/** Effective mute for a channel row: server fields win, expiry-aware. */
export function channelRowMuteState(channel, now = Date.now()) {
    const untilRaw = channel?.notification_muted_until ?? channel?.muted_until ?? null;
    const untilNum = Number(untilRaw);
    const mutedUntil = Number.isFinite(untilNum) && untilNum > 0 ? untilNum : null;
    if (typeof channel?.notification_muted === 'boolean') {
        const muted = channel.notification_muted && (mutedUntil === null || mutedUntil > now);
        return { muted, mutedUntil: muted ? mutedUntil : null };
    }
    return { muted: false, mutedUntil: null };
}

export function getChannelMuteBadgeHtml(channel, now = Date.now()) {
    const { muted, mutedUntil } = channelRowMuteState(channel, now);
    if (!muted) return '';
    const remaining = mutedUntil ? formatChannelMuteRemaining(mutedUntil, now) : '';
    const label = remaining || 'muted';
    const untilText = mutedUntil
        ? getDateTimeFormatter(MUTE_TIME_FORMAT_KIND, MUTE_TIME_FORMAT_OPTIONS).format(new Date(mutedUntil))
        : '';
    const title = untilText ? `Muted until ${untilText}` : 'Muted until unmuted';
    // aria-hidden: the row's own aria-label carries the muted state, so
    // assistive tech does not hear the badge twice. Text is generated
    // from numbers only (no server-controlled strings reach innerHTML).
    return `<span class="channel-muted-badge" aria-hidden="true" title="${escapeHtml(title)}"><i class="ph ph-bell-slash"></i>${escapeHtml(label)}</span>`;
}
