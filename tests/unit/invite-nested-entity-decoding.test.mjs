// UX regression: the decoded invite view was not closed over its own output,
// and the message parser gated on the still-escaped URL token.
// (1) Entity decoding ran exactly two passes. A message token is escaped once
// more by renderMarkdown(), so a doubly-encoded source arrived triple-encoded
// ("&amp;amp;gt;") and the second pass left "&gt;" glued to the code -- or,
// when it preceded the code, its '&' was taken for a parameter separator and
// the whole invite vanished. Mixed-case names hit the same wall one layer
// later ("&amp;AMP;GT;").
// (2) The two edge strips (format chars, markdown backslashes) ran only before
// decoding, so an entity that spells one of those characters survived:
// "CO&#8203;DE1234" probed a code containing a zero-width space while the
// literal ZWSP was stripped, and "https:&#92;&#92;host&#92;invite&#92;CODE"
// kept its backslashes while "https:\/\/host\/invite\/CODE" read CODE.
// (3) MessageParser checked the raw token for a literal "/invite/" before
// delegating to normalizeInviteCode, so a token whose slashes were encoded
// ("https://host/invite&#x2F;CODE") never reached the normalizer even though
// every other surface read the same link as CODE.
// decodeInviteText() is now the single decoded view: Cf strip, backslash
// unescape, bounded fixed-point entity decode, then the same two strips again
// on the decoded text. normalizeInviteCode() matches against it and the
// message parser gates on it. Scalar/stub assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {}, currentUser: { id: 'owner-1' } };
win.AppState = globalThis.AppState;
globalThis.getAvatarColor = () => '#5865f2';
win.getAvatarColor = globalThis.getAvatarColor;

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { normalizeInviteCode } = await import('../../src/js/modules/servers/join-button-feedback.js');

// renderMessageContent resolves a bare `renderMarkdown` global in the app.
globalThis.renderMarkdown = renderMarkdown;
win.renderMarkdown = renderMarkdown;

function tick(ms = 25) {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
}

test('nested and mixed-case entities normalize to the bare code', () => {
    const cases = [
        // Double encoding: the outer layer is what an in-message token adds.
        ['&amp;gt; CODE1234', 'CODE1234'],
        ['&amp;amp;gt; CODE1234', 'CODE1234'],
        ['&amp;amp;lt;CODE1234&amp;amp;gt;', 'CODE1234'],
        // Named entities are matched case-insensitively.
        ['&AMP;GT; CODE1234', 'CODE1234'],
        ['&Amp;Gt;CODE1234&Amp;Gt;', 'CODE1234'],
        ['https://h/invite/CODE1234&QUOT;', 'CODE1234'],
        // The hex marker is case-insensitive too.
        ['https://h/invite/CODE1234&#X2F;', 'CODE1234'],
        ['https://h/invite/CODE1234&#X2f;', 'CODE1234'],
        // An unknown entity is left verbatim by the decoder; its '&' is still
        // a parameter separator after /invite/, so the code ends there.
        ['https://h/invite/CODE1234&unknown;', 'CODE1234'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('an entity inside the code resolves like the character it spells', () => {
    const cases = [
        // A format char is stripped whether it arrives literal or encoded.
        ['https://h/invite/CO\u200bDE1234', 'CODE1234'],
        ['https://h/invite/CO&#8203;DE1234', 'CODE1234'],
        ['https://h/invite/CO&#x200B;DE1234', 'CODE1234'],
        // A markdown backslash escape is dropped whether literal or encoded.
        ['https:\\/\\/h\\/invite\\/CODE1234', 'CODE1234'],
        ['https:&#92;/&#92;/h&#92;/invite&#92;/CODE1234', 'CODE1234'],
        // Entities spelling real code characters still join the code.
        ['https://h/invite/CODE&#95;1234', 'CODE_1234'],
        ['https://h/invite/CODE&#45;1234', 'CODE-1234'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('the message gate reads the same decoded view as normalizeInviteCode', async () => {
    const probes = [];
    win.PlexiAPI = {
        getInvite: async (code) => {
            probes.push(code);
            return { server_name: 'Srv', server_id: 's9', member_count: 3 };
        },
    };
    win.joinServer = async () => true;
    win.showToast = () => {};

    const messages = [
        // The slash after /invite/ is encoded: the raw gate used to miss it.
        'Join https://plexichat.app/invite&#x2F;CODE1234',
        // The /invite/ slashes themselves are encoded.
        'Join https://plexichat.app&#x2F;invite&#x2F;CODE5678',
        // A wrapper nested one level deeper than the token's own escape.
        'Join https://plexichat.app/invite/&amp;gt;CODE9012',
        // Mixed-case named entity at the same spot.
        'Join https://plexichat.app/invite/&AMP;GT;CODE3456',
    ];
    for (const message of messages) {
        const expected = normalizeInviteCode(message);
        const host = win.document.createElement('div');
        host.innerHTML = MessageParser.renderMessageContent(message);
        win.document.body.appendChild(host);
        await tick();
        assert.equal(probes.at(-1), expected, `probe matches normalize for ${JSON.stringify(message)}`);
        host.remove();
    }
    assert.deepEqual(probes, ['CODE1234', 'CODE5678', 'CODE9012', 'CODE3456']);
});

test('a URL without an invite path is still a plain link', async () => {
    const probes = [];
    win.PlexiAPI = {
        getInvite: async (code) => {
            probes.push(code);
            return { server_name: 'Srv', server_id: 's9', member_count: 3 };
        },
    };
    win.joinServer = async () => true;
    win.showToast = () => {};

    for (const message of [
        'See https://plexichat.app/invitation/CODE1234',
        'See https://plexichat.app/invite-friends/CODE1234',
    ]) {
        const host = win.document.createElement('div');
        host.innerHTML = MessageParser.renderMessageContent(message);
        win.document.body.appendChild(host);
        await tick();
        assert.equal(host.innerHTML.includes('invite-embed-placeholder'), false,
            `no invite embed for ${JSON.stringify(message)}`);
        host.remove();
    }
    assert.deepEqual(probes, []);
});
