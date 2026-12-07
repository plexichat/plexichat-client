// Per-channel timed-mute badge helpers: pure scalar/string assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    formatChannelMuteRemaining,
    channelRowMuteState,
    getChannelMuteBadgeHtml,
} from '../../src/js/channel-mute-badge.js';

const NOW = 1_700_000_000_000;
const MIN = 60000;

test('remaining label covers minutes, hours+minutes, and whole hours', () => {
    assert.equal(formatChannelMuteRemaining(NOW + 15 * MIN, NOW), '15m');
    assert.equal(formatChannelMuteRemaining(NOW + 65 * MIN, NOW), '1h 5m');
    assert.equal(formatChannelMuteRemaining(NOW + 60 * MIN, NOW), '1h');
    assert.equal(formatChannelMuteRemaining(NOW + 24 * 60 * MIN, NOW), '24h');
});

test('remaining label is empty for expired or missing expiries', () => {
    assert.equal(formatChannelMuteRemaining(NOW - 1, NOW), '');
    assert.equal(formatChannelMuteRemaining(null, NOW), '');
    assert.equal(formatChannelMuteRemaining('not-a-number', NOW), '');
});

test('row mute state is expiry-aware', () => {
    assert.deepEqual(channelRowMuteState({ notification_muted: false }, NOW), {
        muted: false,
        mutedUntil: null,
    });
    assert.deepEqual(channelRowMuteState({ notification_muted: true }, NOW), {
        muted: true,
        mutedUntil: null,
    });
    assert.deepEqual(
        channelRowMuteState(
            { notification_muted: true, notification_muted_until: NOW + 15 * MIN },
            NOW,
        ),
        { muted: true, mutedUntil: NOW + 15 * MIN },
    );
    assert.deepEqual(
        channelRowMuteState(
            { notification_muted: true, notification_muted_until: NOW - 1 },
            NOW,
        ),
        { muted: false, mutedUntil: null },
    );
    assert.deepEqual(channelRowMuteState({}, NOW), { muted: false, mutedUntil: null });
});

test('badge html shows remaining window and an until title', () => {
    const html = getChannelMuteBadgeHtml(
        { notification_muted: true, notification_muted_until: NOW + 15 * MIN },
        NOW,
    );
    assert.match(html, /channel-muted-badge/);
    assert.match(html, />15m<\/span>/);
    assert.match(html, /Muted until /);
    assert.match(html, /ph-bell-slash/);
});

test('indefinite mute badge says muted with no countdown', () => {
    const html = getChannelMuteBadgeHtml({ notification_muted: true }, NOW);
    assert.match(html, />muted<\/span>/);
    assert.match(html, /Muted until unmuted/);
});

test('unmuted and expired channels render no badge', () => {
    assert.equal(getChannelMuteBadgeHtml({ notification_muted: false }, NOW), '');
    assert.equal(
        getChannelMuteBadgeHtml(
            { notification_muted: true, notification_muted_until: NOW - 5000 },
            NOW,
        ),
        '',
    );
});
