import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Behavioral tests for the message renderer: message grouping (Slack-style
// compact rows), tombstone flag-gating, read-receipt status icons, and XSS
// escaping. These run the REAL MessageRenderer module against a happy-dom
// document and its production entry point (createMessageElement /
// renderMessages) — no source regexes.

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-renderer.js');
const MessageRenderer = window.MessageRenderer;

// Minimal stand-ins for the app globals the renderer reads. The real ones are
// provided by state.js/ui.js in the app; here they are deterministic.
const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeHtml;
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.formatTimestamp = () => '12:00';
globalThis.loadAvatarByUserId = () => {};
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeHtml;
window.loadAvatarByUserId = () => {};

const CHANNEL = 'chan-visual';

function makeAppState(messages, currentUser = { id: 'user-1' }) {
    const state = {
        currentUser,
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: messages },
        lastRead: {},
        messagingSettings: { read_receipts_enabled: true },
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

// Render every message through the production element builder, exactly the
// path renderMessages uses, and return the resulting row elements.
function renderRows(messages, messagingSettings = { read_receipts_enabled: true }) {
    makeAppState(messages);
    window.AppState.messagingSettings = messagingSettings;
    return messages.map((msg, i) => MessageRenderer.createMessageElement(msg, messages, i, {}));
}

test('same-author burst inside 5 minutes renders as compact grouped rows', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 'm1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'first', created_at: now - 60_000 },
        { id: 'm2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'second', created_at: now - 30_000 },
        { id: 'm3', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'third', created_at: now },
    ]);

    assert.equal(rows.length, 3);
    assert.equal(rows[0].classList.contains('message-compact'), false, 'first row of a group is full');
    assert.equal(rows[1].classList.contains('message-compact'), true, 'second row collapses');
    assert.equal(rows[2].classList.contains('message-compact'), true, 'third row collapses');

    const fullHeaders = rows.filter((el) => el.querySelector('.message-header')).length;
    assert.equal(fullHeaders, 1, 'author header appears once per group');
    assert.ok(rows[1].querySelector('.message-text'), 'collapsed row still renders its text');
});

test('digit-only string created_at timestamps still group', () => {
    // The payload may carry String(created_at): `new Date('1718452800000')` is
    // Invalid Date, so subtracting raw values gave NaN and grouping silently
    // stopped. The renderer must normalize before comparing.
    const now = Date.now();
    const rows = renderRows([
        { id: 'str1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'first', created_at: String(now - 60_000) },
        { id: 'str2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'second', created_at: String(now - 30_000) },
    ]);

    assert.equal(rows[0].classList.contains('message-compact'), false, 'first row of a group is full');
    assert.equal(rows[1].classList.contains('message-compact'), true,
        'digit-only string created_at must still group');
});

test('grouping breaks on author change, long gaps, and replies', () => {
    const now = Date.now();
    const longGap = 10 * 60 * 1000; // > 5-minute compact threshold
    const rows = renderRows([
        { id: 'a1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'hi', created_at: now - longGap },
        { id: 'a2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'still me, much later', created_at: now },
        { id: 'a3', channel_id: CHANNEL, author_id: 'user-3', author_username: 'bo', content: 'other author', created_at: now },
        { id: 'a4', channel_id: CHANNEL, author_id: 'user-3', author_username: 'bo', content: 'a reply', created_at: now, reply_to_id: 'a1' },
    ]);

    const compact = rows.map((el) => el.classList.contains('message-compact'));
    assert.deepEqual(compact, [false, false, false, false],
        'long gap, author change, and reply_to_id must each break the group');
});

test('grouping is disabled by the compact_messages_enabled setting', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 'g1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'one', created_at: now - 1000 },
        { id: 'g2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'two', created_at: now },
    ]);
    assert.equal(rows[1].classList.contains('message-compact'), true, 'grouped by default');

    const rows2 = renderRows([
        { id: 'g3', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'one', created_at: now - 1000 },
        { id: 'g4', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'two', created_at: now },
    ], { read_receipts_enabled: true, compact_messages_enabled: false });
    assert.equal(rows2[1].classList.contains('message-compact'), false, 'setting disables grouping');
});

test('deleted and automod messages render as tombstones, not normal rows', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 't1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'gone', created_at: now, deleted: true },
        {
            id: 't2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana',
            content: 'gone', created_at: now, metadata: { automod_removed: true },
        },
        // Text that LOOKS like a tombstone must not become one (flag-driven only).
        { id: 't3', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'Message deleted by user', created_at: now },
    ]);

    assert.match(rows[0].className, /message-tombstone-deleted/);
    assert.match(rows[1].className, /message-tombstone-automod/);
    assert.match(rows[0].textContent, /Message deleted by user/);
    assert.match(rows[1].textContent, /Message removed by Automod/);
    assert.ok(rows[2].querySelector('.message-text'), 'lookalike text renders as a normal message');
    assert.match(rows[2].querySelector('.message-text').textContent, /Message deleted by user/);
});

test('own messages show sent/delivered/read status icons from receipt data', () => {
    // Timestamps are spaced beyond the 5-minute compact threshold so every
    // row renders full (compact rows intentionally omit the status icon).
    const now = Date.now();
    const step = 6 * 60 * 1000;
    const rows = renderRows([
        { id: 's1', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'sent only', created_at: now - 2 * step },
        { id: 's2', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'delivered', created_at: now - step, delivery_count: 2 },
        { id: 's3', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'read', created_at: now, read_by: [{ id: 'u9', username: 'ana' }] },
    ]);

    const statusOf = (el) => el.querySelector('.message-header .status-icon')?.className ?? '';
    assert.match(statusOf(rows[0]), /\bsent\b/);
    assert.match(statusOf(rows[1]), /\bdelivered\b/);
    assert.match(statusOf(rows[2]), /\bread\b/);
});

test('other users messages never show receipt status icons', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 'o1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'theirs', created_at: now, read_by: [{ id: 'u1', username: 'me' }] },
    ]);
    assert.equal(rows[0].querySelector('.message-header .status-icon'), null, 'receipt ticks are own-message only');
});

test('read receipts can be disabled by messaging settings', () => {
    const now = Date.now();
    const state = makeAppState([
        { id: 's9', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'quiet', created_at: now, read_by: [{ id: 'u9', username: 'ana' }] },
    ]);
    state.messagingSettings.read_receipts_enabled = false;
    const el = MessageRenderer.createMessageElement(state.messages[CHANNEL][0], state.messages[CHANNEL], 0, {});
    assert.equal(el.querySelector('.message-header .status-icon'), null, 'no status icon when receipts disabled');
});

test('message HTML is escaped: markup in content cannot inject elements', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 'x1', channel_id: CHANNEL, author_id: 'user-2', author_username: '<img src=x onerror=alert(1)>', content: '<script>window.__pwned = true</script>', created_at: now },
    ]);

    assert.equal(window.__pwned, undefined, 'script tag must not execute');
    assert.equal(rows[0].querySelector('script'), null, 'no script element injected');
    assert.equal(rows[0].querySelector('img'), null, 'no img element injected from username');
    assert.match(rows[0].querySelector('.message-text').textContent, /<script>/, 'content survives as literal text');
});

test('reactions render emoji and count, and flag the current user', () => {
    const now = Date.now();
    const rows = renderRows([
        {
            id: 'rc1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'react to me', created_at: now,
            reactions: [
                { emoji: '👍', count: 3, me: true },
                { emoji: '🎉', count: 1, me: false },
            ],
        },
    ]);

    const reactionEls = [...rows[0].querySelectorAll('.reaction')];
    assert.equal(reactionEls.length, 2);
    assert.match(reactionEls[0].className, /\bme\b/, 'own reaction flagged');
    assert.doesNotMatch(reactionEls[1].className, /\bme\b/);
    assert.equal(reactionEls[0].querySelector('.reaction-count').textContent, '3');
    assert.equal(reactionEls[0].dataset.emoji, '👍');
});

test('replies reference the original author and preview text', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 'p1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'original message body', created_at: now },
        { id: 'p2', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'a reply', created_at: now, reply_to_id: 'p1' },
    ]);

    const ref = rows[1].querySelector('.message-reply-ref');
    assert.ok(ref, 'reply reference rendered');
    assert.equal(ref.dataset.replyId, 'p1');
    assert.match(ref.textContent, /ana/);
    assert.match(ref.textContent, /original message body/);
});

test('renderMessages paints rows into #messages-list and throttles same-channel rerenders', async () => {
    const now = Date.now();
    makeAppState([
        { id: 'r1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'one', created_at: now },
        { id: 'r2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'two', created_at: now },
    ]);
    const list = document.createElement('div');
    list.id = 'messages-list';
    document.body.appendChild(list);

    await MessageRenderer.renderMessages(CHANNEL, {});
    assert.equal(list.querySelectorAll('.message').length, 2);

    // Mutate state, then re-render the same channel immediately: throttled.
    window.AppState.messages[CHANNEL].push({ id: 'r3', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'three', created_at: now });
    await MessageRenderer.renderMessages(CHANNEL, {});
    assert.equal(list.querySelectorAll('.message').length, 2,
        'same-channel rerender within throttle window must be skipped');
    list.remove();
});

test('renderMessages shows the empty state for channels with no messages', async () => {
    // Distinct channel id: the module throttles same-channel rerenders for
    // 500ms, and the throttle test above just rendered `CHANNEL`.
    const EMPTY_CHANNEL = 'chan-empty';
    makeAppState([]);
    const list = document.createElement('div');
    list.id = 'messages-list';
    document.body.appendChild(list);

    await MessageRenderer.renderMessages(EMPTY_CHANNEL, {});
    const empty = list.querySelector('.no-messages');
    assert.match(empty.textContent, /No messages yet/);
    assert.match(empty.textContent, /Start the conversation/);
    assert.ok(empty.querySelector('.no-messages-icon i'), 'empty state carries a glyph rather than bare text');
    assert.match(empty.querySelector('.no-messages-title').textContent, /No messages yet/);
    list.remove();
});

test('service events render as centered system notes, not author rows', () => {
    const now = Date.now();
    const rows = renderRows([
        {
            id: 'sys1', channel_id: CHANNEL, author_id: '0', author_username: 'User 0',
            content: 'Ada joined the conversation', created_at: now,
            metadata: { system: true, event_type: 'user_added' },
        },
        {
            id: 'sys2', channel_id: CHANNEL, author_id: '0', author_username: 'User 0',
            content: 'The group was renamed', created_at: now, message_type: 'system',
            metadata: { event_type: 'group_renamed' },
        },
    ]);

    for (const row of rows) {
        assert.ok(row.classList.contains('message-system'), 'system rows carry their own layout class');
        assert.equal(row.getAttribute('role'), 'note');
        assert.equal(row.querySelector('.message-avatar'), null, 'no author avatar is invented for id 0');
        assert.equal(row.querySelector('.message-header'), null, 'no author header is invented for id 0');
        assert.equal(row.querySelector('.message-actions'), null, 'no reply/react actions on service events');
        assert.equal(row.classList.contains('message-compact'), false, 'system rows never collapse into a group');
        assert.doesNotMatch(row.textContent, /User 0/);
    }

    assert.ok(rows[0].querySelector('.message-system-icon.ph-user-plus'), 'user_added uses the add-member glyph');
    assert.ok(rows[1].querySelector('.message-system-icon.ph-pencil-simple'), 'group_renamed uses the edit glyph');
    assert.match(rows[0].querySelector('.message-system-text').textContent, /Ada joined/);
    assert.match(rows[0].getAttribute('aria-label'), /^System message: Ada joined/);
});

// The message row and its actions are keyboard-reachable: the row is a tab
// stop, reaction chips are buttons that report their pressed state, and every
// icon-only control carries an accessible name.

test('reaction chips are buttons that expose their pressed state', () => {
    const now = Date.now();
    const rows = renderRows([
        {
            id: 'rc2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'react', created_at: now,
            reactions: [
                { emoji: '👍', count: 3, me: true },
                { emoji: '🎉', count: 1, me: false },
            ],
        },
    ]);

    const chips = [...rows[0].querySelectorAll('.reaction')];
    assert.deepEqual(chips.map((chip) => chip.tagName), ['BUTTON', 'BUTTON'],
        'chips must be real buttons so they are focusable and activatable');
    assert.equal(chips[0].getAttribute('aria-pressed'), 'true', 'own reaction reports pressed');
    assert.equal(chips[1].getAttribute('aria-pressed'), 'false');
    assert.match(chips[0].getAttribute('aria-label'), /3 reactions, including yours/);
    assert.match(chips[1].getAttribute('aria-label'), /1 reaction$/);
});

test('read-receipt ticks are buttons: interactive when read, disabled otherwise', () => {
    const now = Date.now();
    const step = 6 * 60 * 1000;
    const rows = renderRows([
        { id: 'k1', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'sent only', created_at: now - 2 * step },
        { id: 'k2', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'read', created_at: now, read_by: [{ id: 'u9', username: 'ana' }] },
    ]);

    const sent = rows[0].querySelector('.status-icon');
    const read = rows[1].querySelector('.status-icon');
    assert.equal(sent.tagName, 'BUTTON');
    assert.equal(read.tagName, 'BUTTON');
    assert.equal(sent.disabled, true, 'inert ticks must not be tab stops');
    assert.equal(read.disabled, false, 'the readers list is reachable by keyboard');
    assert.match(read.getAttribute('aria-label'), /Read by ana/);
});

test('reader names are escaped once in the tick label and tooltip', () => {
    const now = Date.now();
    const rows = renderRows([
        {
            id: 'x1', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'hi', created_at: now,
            read_by: [{ id: 'u1', username: 'Tom & Jerry' }, { id: 'u2', username: '<script>' }],
        },
    ]);

    const tick = rows[0].querySelector('.status-icon.read');
    // setAttribute is already unescaped, so the label reads the names exactly.
    assert.equal(tick.getAttribute('aria-label'), 'Read by Tom & Jerry, <script>. Open the list of readers');
    assert.equal(tick.title, 'Read by: Tom & Jerry, <script>');
    // The serialized markup escapes each name once, not twice. (The DOM
    // serializer only escapes `&` in attribute values, hence the narrower
    // assertion.)
    const html = rows[0].outerHTML;
    assert.match(html, /Read by Tom &amp; Jerry, <script>\./);
    assert.doesNotMatch(html, /&amp;amp;|&amp;lt;/);
});

test('message rows are focusable and carry an accessible name', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 'f1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'hello there', created_at: now },
    ]);

    assert.equal(rows[0].getAttribute('tabindex'), '0', 'rows are tab stops');
    assert.equal(rows[0].getAttribute('role'), 'article');
    const label = rows[0].getAttribute('aria-label');
    assert.match(label, /ana/);
    assert.match(label, /hello there/);
});

test('reply references and hover actions expose accessible names', () => {
    const now = Date.now();
    const rows = renderRows([
        { id: 'r1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana', content: 'original', created_at: now },
        { id: 'r2', channel_id: CHANNEL, author_id: 'user-1', author_username: 'me', content: 'mine', created_at: now, reply_to_id: 'r1' },
    ]);

    const ref = rows[1].querySelector('.message-reply-ref');
    assert.equal(ref.tagName, 'BUTTON', 'reply reference is activatable by keyboard');
    assert.match(ref.getAttribute('aria-label'), /ana/);

    const buttons = [...rows[1].querySelectorAll('.message-actions button')];
    assert.deepEqual(
        buttons.map((btn) => btn.getAttribute('aria-label')),
        ['Add reaction', 'Reply', 'Edit message', 'Delete message'],
    );
    for (const btn of buttons) {
        assert.equal(btn.getAttribute('type'), 'button');
    }
});
