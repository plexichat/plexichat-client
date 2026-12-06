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
        ? new Date(mutedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : '';
    const title = untilText ? `Muted until ${untilText}` : 'Muted until unmuted';
    // aria-hidden: the row's own aria-label carries the muted state, so
    // assistive tech does not hear the badge twice. Text is generated
    // from numbers only (no server-controlled strings reach innerHTML).
    return `<span class="channel-muted-badge" aria-hidden="true" title="${escapeHtml(title)}"><i class="ph ph-bell-slash"></i>${escapeHtml(label)}</span>`;
}
