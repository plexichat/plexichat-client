/**
 * Scalar contract for the composer access-state model.
 *
 * updateMessageInputStatus() used to know only a server timeout: it disabled
 * the textarea but left the Send button live, and a channel without a
 * `messages.send` grant looked exactly like a ready composer. The decision was
 * extracted to src/js/app/composer-access.js so each state is asserted with
 * plain values -- no happy-dom DOM diffing (same scalar style as the composer
 * send/timeout CSS guards).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    COMPOSER_ACCESS,
    formatBlockDuration,
    isDirectConversation,
    resolveComposerAccess,
} from '../../src/js/app/composer-access.js';

const JS_DIR = fileURLToPath(new URL('../../src/js', import.meta.url));
const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function cssBlock(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('a ready composer keeps the channel placeholder and stays enabled', () => {
    const state = resolveComposerAccess({ hasChannel: true, channelName: 'general' });
    assert.equal(state.kind, COMPOSER_ACCESS.READY);
    assert.equal(state.disabled, false);
    assert.equal(state.placeholder, 'Message #general');
    assert.equal(state.noticeText, null);
    assert.equal(state.remainingSeconds, 0);
});

test('no selected channel explains what to do instead of leaving the old placeholder', () => {
    const state = resolveComposerAccess({ hasChannel: false });
    assert.equal(state.kind, COMPOSER_ACCESS.READY);
    assert.equal(state.disabled, false);
    assert.equal(state.placeholder, 'Select a channel');
});

test('a DM keeps its recipient placeholder and is never permission-gated', () => {
    const state = resolveComposerAccess({
        hasChannel: true,
        channelName: 'alice',
        isDM: true,
        permissionsApply: false,
        permissionsKnown: true,
        canSendMessages: false,
    });
    assert.equal(state.kind, COMPOSER_ACCESS.READY);
    assert.equal(state.disabled, false);
    assert.equal(state.placeholder, 'Message alice');
});

test('a server timeout never blocks a direct conversation', () => {
    // Timeouts are membership state on one server; opening a DM while timed
    // out there must leave the DM composer usable (the backend only gates
    // server-channel sends). The stale currentServer made the DM look like a
    // server channel and locked it with a countdown.
    const now = 1_000_000;
    for (const channelName of ['alice', 'Project group', 'Personal Notes']) {
        const state = resolveComposerAccess({
            hasChannel: true,
            channelName,
            isDM: true,
            timeoutUntilMs: now + 65_000,
            timeoutReason: 'spam',
            nowMs: now,
        });
        assert.equal(state.kind, COMPOSER_ACCESS.READY, `${channelName} stays usable`);
        assert.equal(state.disabled, false);
        assert.equal(state.placeholder, `Message ${channelName}`);
        assert.equal(state.noticeText, null);
    }
});

test('an active timeout disables the composer and carries a countdown', () => {
    const now = 1_000_000;
    const state = resolveComposerAccess({
        hasChannel: true,
        channelName: 'general',
        timeoutUntilMs: now + 65_000,
        timeoutReason: 'spam',
        nowMs: now,
    });
    assert.equal(state.kind, COMPOSER_ACCESS.TIMEOUT);
    assert.equal(state.disabled, true);
    assert.equal(state.remainingSeconds, 65);
    assert.equal(state.placeholder, 'You are timed out for another 1m 5s');
    assert.match(state.noticeText, /temporarily restricted/);
    assert.match(state.noticeText, /Reason: spam/);
});

test('an expired or malformed timeout no longer blocks the composer', () => {
    const now = 1_000_000;
    for (const timeoutUntilMs of [now - 1, now, null, undefined, '', 'not-a-date']) {
        const state = resolveComposerAccess({
            hasChannel: true,
            channelName: 'general',
            timeoutUntilMs,
            nowMs: now,
        });
        assert.equal(state.kind, COMPOSER_ACCESS.READY, `timeout ${String(timeoutUntilMs)} must not block`);
        assert.equal(state.disabled, false);
    }
});

test('a known missing send grant disables the composer with a hard-denial explanation', () => {
    const state = resolveComposerAccess({
        hasChannel: true,
        channelName: 'announcements',
        permissionsApply: true,
        permissionsKnown: true,
        canSendMessages: false,
    });
    assert.equal(state.kind, COMPOSER_ACCESS.NO_PERMISSION);
    assert.equal(state.disabled, true);
    assert.equal(state.placeholder, 'You cannot send messages in this channel');
    assert.match(state.noticeText, /do not have permission/);
});

test('unknown permissions fail open instead of locking everyone out before load', () => {
    const state = resolveComposerAccess({
        hasChannel: true,
        channelName: 'general',
        permissionsKnown: false,
        canSendMessages: false,
    });
    assert.equal(state.kind, COMPOSER_ACCESS.READY);
    assert.equal(state.disabled, false);
});

test('timeout, permission denial and readiness are distinct states', () => {
    const now = 1_000_000;
    const timeout = resolveComposerAccess({
        hasChannel: true, channelName: 'g', timeoutUntilMs: now + 5000, nowMs: now,
    });
    const denied = resolveComposerAccess({
        hasChannel: true, channelName: 'g', permissionsKnown: true, canSendMessages: false,
    });
    const ready = resolveComposerAccess({ hasChannel: true, channelName: 'g' });
    assert.notEqual(timeout.kind, denied.kind);
    assert.notEqual(timeout.kind, ready.kind);
    assert.notEqual(denied.kind, ready.kind);
    assert.notEqual(timeout.noticeText, denied.noticeText);
    assert.notEqual(timeout.placeholder, denied.placeholder);
});

test('a timeout wins over a permission denial so the countdown is not lost', () => {
    const now = 1_000_000;
    const state = resolveComposerAccess({
        hasChannel: true,
        channelName: 'g',
        timeoutUntilMs: now + 5000,
        nowMs: now,
        permissionsKnown: true,
        canSendMessages: false,
    });
    assert.equal(state.kind, COMPOSER_ACCESS.TIMEOUT);
});

test('duration labels stay short and never go negative', () => {
    assert.equal(formatBlockDuration(0), '0s');
    assert.equal(formatBlockDuration(5), '5s');
    assert.equal(formatBlockDuration(60), '1m 0s');
    assert.equal(formatBlockDuration(65), '1m 5s');
    assert.equal(formatBlockDuration(-3), '0s');
    assert.equal(formatBlockDuration('abc'), '0s');
});

test('direct conversations are classified conservatively', () => {
    for (const type of ['dm', 'group_dm', 'notes', null, undefined]) {
        assert.equal(isDirectConversation(type), true, `${String(type)} is direct`);
    }
    for (const type of ['text', 'announcement', 'voice']) {
        assert.equal(isDirectConversation(type), false, `${type} is server-scoped`);
    }
});

test('the shell renders the shared state and emits composer:status', () => {
    const source = read(path.join(JS_DIR, 'modules/servers/parts/server-channels-menus.js'));
    assert.match(source, /resolveComposerAccess\(/);
    assert.match(source, /hasPermission\(serverId,\s*'messages\.send'\)/);
    assert.match(source, /hasOwnProperty\.call\(AppState\.permissions,\s*serverId\)/);
    // Direct conversations (dm, group_dm, notes) are classified the same way
    // here as everywhere else in selectChannel, so their placeholder is not
    // "#channel" and a stale server timeout is not applied to them.
    assert.match(source, /isDM: isDirectConversation\(channel\?\.channel_type\)/);
    assert.match(source, /classList\.add\('cannot-send'\)/);
    assert.match(source, /className = 'permission-notice'/);
    assert.match(source, /new CustomEvent\('composer:status'/);
});

test('a blocked composer cannot be submitted from the Send button', () => {
    const source = read(path.join(JS_DIR, 'app/listeners-composer.js'));
    assert.match(source, /addEventListener\("composer:status"/);
    assert.match(source, /if \(composerSendInFlight \|\| composerBlocked\) return;/);
    assert.match(source, /composerSubmitButton\.disabled = composerBlocked/);
});

test('permission and timeout states are styled differently', () => {
    const css = read(path.join(CSS_DIR, 'layout/main-content.css'));
    const denied = cssBlock(css, '.message-input-container.cannot-send .permission-notice');
    const timedOut = cssBlock(css, '.message-input-container.timed-out .timeout-notice');
    assert.match(denied, /var\(--danger\)/);
    assert.doesNotMatch(denied, /var\(--warning\)/);
    assert.match(timedOut, /var\(--warning\)/);
});
