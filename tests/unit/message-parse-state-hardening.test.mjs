// Two regressions in the message parsing / state layer:
//
// 1) MessageParser._isSafeUrl only checked the first two characters for the
//    "//", "/\", "\/" and "\\" authority forms.  The WHATWG URL parser strips
//    ASCII control characters anywhere in a URL before resolving the
//    authority, so "/\t/evil.com" (tab between the separators) passed the
//    gate yet the browser resolved it to the off-site host "evil.com".
//
// 2) MessageState's gateway handlers key plain-object state maps directly
//    with payload fields (channel_id / user_id / author_id).  Keys such as
//    "__proto__" resolve to Object.prototype, so a malicious peer could
//    delete global built-ins (delete Object.prototype.toString via
//    handleTypingStop) or mutate the prototype of a typing-entry object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

test('_isSafeUrl rejects control characters that can smuggle an off-site authority', () => {
    // A control character between the two separators makes the browser strip
    // it and see "//evil.com" / "\\evil.com".  The gate must reject it.
    for (const url of [
        '/\t/evil.com/x.png',
        '/\n/evil.com/x.png',
        '/\r/evil.com/x.png',
        '/\u0000/evil.com/x.png',
        '/\u000B/evil.com/x.png',
        '/\u001F\\evil.com/x.png',
        '\t/\t/evil.com/x.png',
    ]) {
        assert.equal(MessageParser._isSafeUrl(url), false, `must reject ${JSON.stringify(url)}`);
    }
    // The same trick cannot smuggle a javascript: scheme past the allow list.
    assert.equal(MessageParser._isSafeUrl('java\tscript:alert(1)'), false);
    assert.equal(MessageParser._isSafeUrl('java\nscript:alert(1)'), false);
});

test('_isSafeUrl still accepts the intended schemes', () => {
    assert.equal(MessageParser._isSafeUrl('https://cdn.example/x.png'), true);
    assert.equal(MessageParser._isSafeUrl('http://cdn.example/x.png'), true);
    assert.equal(MessageParser._isSafeUrl('/api/v1/media/x'), true);
    assert.equal(MessageParser._isSafeUrl('mailto:a@b.example'), true);
    // Pre-existing guards must stay intact.
    assert.equal(MessageParser._isSafeUrl('//evil.com/x.png'), false);
    assert.equal(MessageParser._isSafeUrl('/\\evil.com/x.png'), false);
    assert.equal(MessageParser._isSafeUrl('javascript:alert(1)'), false);
});

test('a hostile custom-emoji URL with an embedded control char is never rendered', () => {
    globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [] };
    window.AppState = globalThis.AppState;
    globalThis.EmojiPicker = {
        serverEmojis: [{ id: '1', url: '/\t/evil.example/x.png' }],
    };
    window.EmojiPicker = globalThis.EmojiPicker;
    MessageParser._emojiLookupServerId = null;
    MessageParser._emojiLookupMap = null;

    const render = (html) => {
        const host = document.createElement('div');
        host.innerHTML = html;
        return host;
    };

    for (const html of [
        MessageParser.renderEmoji('<:a1:1>'),
        MessageParser.renderMessageContent('<:a1:1>'),
    ]) {
        const host = render(html);
        assert.equal(host.querySelectorAll('img').length, 0, 'no off-site image is injected');
        assert.match(host.textContent, /:a1:/, 'the emoji falls back to its text form');
    }
});

// --- Prototype pollution / prototype tampering ---------------------------

function makeState() {
    const state = {
        currentUser: { id: 'me' },
        currentChannel: { id: 'chan-1' },
        messages: {},
        unreadCounts: {},
        typingUsers: {},
        members: {},
        servers: [],
        dmChannels: [],
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

makeState();
await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

test('a "__proto__" channel/user key cannot delete Object.prototype methods', () => {
    makeState();
    const originalToString = Object.prototype.toString;
    try {
        // channel_id "__proto__" makes AppState.typingUsers[...] resolve to
        // Object.prototype; user_id "toString" used to be deleted from it.
        MessageState.handleTypingStop({ channel_id: '__proto__', user_id: 'toString' });
        assert.equal(Object.prototype.toString, originalToString);
        assert.equal(typeof ({}).toString, 'function');
    } finally {
        Object.prototype.toString = originalToString;
    }
});

test('a "__proto__" user key cannot reparent a typing entry', () => {
    const state = makeState();
    MessageState.handleTypingStart({
        channel_id: 'chan-1',
        user_id: '__proto__',
        username: 'pwn',
    });
    const entry = state.typingUsers['chan-1'];
    if (entry) {
        assert.equal(Object.getPrototypeOf(entry), Object.prototype);
    }
    // No global Object.prototype pollution either.
    assert.equal(Object.prototype.username, undefined);
});

test('gateway handlers ignore unsafe channel keys without throwing', () => {
    makeState();
    for (const key of ['__proto__', 'constructor', 'prototype']) {
        assert.doesNotThrow(() => MessageState.handleNewMessage({
            id: 'm1', channel_id: key, author_id: 'other', content: 'x', created_at: 1,
        }, {}));
        assert.doesNotThrow(() => MessageState.handleMessageUpdate({ id: 'm1', channel_id: key }, {}));
        assert.doesNotThrow(() => MessageState.handleMessageAck({ channel_id: key, user_id: 'u2', message_id: 1 }));
        assert.doesNotThrow(() => MessageState.handleReactionAdd({ channel_id: key, message_id: 'm1', emoji: 'x' }, () => {}));
        assert.doesNotThrow(() => MessageState.handleTypingStart({ channel_id: key, user_id: 'u2' }));
        assert.equal(Object.prototype.pwned, undefined);
    }
});

test('legitimate typing and message flows still work', () => {
    const state = makeState();
    MessageState.handleNewMessage({
        id: 'm2', channel_id: 'chan-1', author_id: 'other', content: 'hello', created_at: 1,
    }, {});
    assert.equal(state.messages['chan-1'].length, 1);

    MessageState.handleTypingStart({ channel_id: 'chan-1', user_id: 'u2', username: 'Ada' });
    assert.ok(state.typingUsers['chan-1']?.u2, 'typing entry is recorded');
    MessageState.handleTypingStop({ channel_id: 'chan-1', user_id: 'u2' });
    assert.equal(state.typingUsers['chan-1']?.u2, undefined, 'typing entry is removed');
});
