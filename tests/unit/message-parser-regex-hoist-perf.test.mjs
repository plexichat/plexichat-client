// Scalar regression for the renderMessageContent() regex hoist.
// MessageParser.renderMessageContent is a hot path (every message render on
// virtual-list scroll, reconnect and thread open). Its four constant /g regex
// literals used to be rebuilt on every call. They are now one lazily built,
// shared set whose lastIndex is reset on access. Pure/scalar assertions only:
// no DOM deep-diff, just build counts, object identity and render output.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser-shaped globals: the module assigns window.MessageParser at
// import time and guards the rest behind typeof checks.
globalThis.window = globalThis.window || {};
globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [] };
globalThis.window.AppState = globalThis.AppState;
globalThis.EmojiPicker = { serverEmojis: [] };
globalThis.window.EmojiPicker = globalThis.EmojiPicker;

const {
    MessageParser,
    getMessageParserRegexes,
    clearMessageParserRegexes,
    messageParserRegexStats,
} = await import('../../src/js/modules/messages/message-parser.js');

// Avoid leaving secure-media poll timers behind.
MessageParser.loadSecureMedia = () => {};

test('message-render regexes are built once across many renders', () => {
    clearMessageParserRegexes();
    assert.equal(messageParserRegexStats.builds, 0, 'regex set starts unbuilt after reset');

    const first = getMessageParserRegexes();
    assert.equal(messageParserRegexStats.builds, 1, 'first access builds the set once');
    assert.equal(first.customEmoji.global, true, 'custom-emoji regex is global');
    assert.equal(first.attachment.global, true, 'attachment regex is global');
    assert.equal(first.inlineImage.global, true, 'inline-image regex is global');
    assert.equal(first.url.global, true, 'general-URL regex is global');

    for (let i = 0; i < 2000; i += 1) {
        MessageParser.renderMessageContent('plain message ' + i);
    }
    assert.equal(messageParserRegexStats.builds, 1,
        '2000 renderMessageContent calls must not rebuild the regexes');
    assert.equal(Object.is(getMessageParserRegexes(), first), true,
        'the exact same regex set object is reused');
});

test('hoisted regexes keep render output identical and stateless across calls', () => {
    clearMessageParserRegexes();
    const a = MessageParser.renderMessageContent('hello world');
    const b = MessageParser.renderMessageContent('hello world');
    assert.equal(a, b, 'repeat render is unaffected by shared lastIndex');
    assert.equal(messageParserRegexStats.builds, 1,
        'a mixed batch of renders still builds only one regex set');

    const urlHtml = MessageParser.renderMessageContent('see https://example.com/doc');
    assert.equal(typeof urlHtml, 'string');
    assert.equal(urlHtml.includes('<a href='), true, 'general-URL link still renders');
    assert.equal(messageParserRegexStats.builds, 1,
        'URL/emoji paths reuse the same single build');
});
