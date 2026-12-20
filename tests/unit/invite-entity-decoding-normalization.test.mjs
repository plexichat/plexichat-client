// UX regression: escaped invite text was only half-decoded.
// normalizeInviteCode decoded the four named wrapper entities escapeHtml()
// emits (&lt; &gt; &quot; &#39;), but every other escaped form still reached the
// probe/redeem verbatim. Numeric entities were the worst: their '#' was taken
// for a fragment marker by the query cut, so
// "https:&#x2F;&#x2F;plexichat.app&#x2F;invite&#x2F;CODE1234" normalized to
// "https:" and ".../invite/CODE1234&#x2F;" to "CODE&" -- codes that never
// exist, while the same link pasted unescaped read CODE1234. &amp; glued its
// trailing ';' to the code ("CODE1234&amp"), &apos;/&#96;/&#x27; wrappers
// stayed wrapped, and a markdown-source paste ("https:\/\/...\/invite\/CODE",
// "CODE\_1234") kept its backslash escapes. The in-message URL token is
// escaped once more by renderMarkdown(), so a literal entity in a message
// arrives double-escaped ("&amp;#x2F;") and needs the second decode pass.
// normalizeInviteCode now decodes named + numeric entities (two passes) and
// drops markdown backslash escapes before its strips, and the query cut also
// ends at a decoded '&' parameter separator. No token_urlsafe code contains
// '&', '#', ';' or a backslash, so this only ever restores the intended code.
// Scalar/attribute assertions only -- no DOM deep-diff.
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
const {
    isDeadInviteParked,
    normalizeInviteCode,
    parkDeadInvite,
    resetDeadInviteParking,
} = await import('../../src/js/modules/servers/join-button-feedback.js');
const { joinServer: joinFromActions, handleInviteCode: handleFromActions } = await import(
    '../../src/js/modules/servers/server-actions.js',
);
const { joinServer: joinFromMembership } = await import(
    '../../src/js/modules/servers/parts/server-membership.js',
);
const { handleInviteCode: handleFromParts } = await import(
    '../../src/js/modules/servers/parts/server-unread-create.js',
);

// renderMessageContent resolves a bare `renderMarkdown` global in the app.
globalThis.renderMarkdown = renderMarkdown;
win.renderMarkdown = renderMarkdown;

function tick(ms = 25) {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
}

test('named and numeric entities normalize to the bare code', () => {
    const cases = [
        // Numeric entities: the '#' inside them used to be cut as a
        // fragment, leaving "https:" / "CODE&" as the probed code.
        ['https:&#x2F;&#x2F;plexichat.app&#x2F;invite&#x2F;CODE1234', 'CODE1234'],
        ['https://plexichat.app/invite/CODE1234&#x2F;', 'CODE1234'],
        ['https://plexichat.app/invite/CODE1234&#47;', 'CODE1234'],
        ['https://plexichat.app/invite/CODE1234&#x3E;', 'CODE1234'],
        ['https://plexichat.app/invite/CODE1234&#62;', 'CODE1234'],
        ['&#96;CODE1234&#96;', 'CODE1234'],
        ['&#x27;CODE1234&#x27;', 'CODE1234'],
        ['&#x22;CODE1234&#x22;', 'CODE1234'],
        // Named forms beyond the round-9 wrapper set.
        ['&apos;CODE1234&apos;', 'CODE1234'],
        // A decoded '&' is a parameter separator, not part of the code.
        ['https://plexichat.app/invite/CODE1234&amp;ref=x', 'CODE1234'],
        ['https://plexichat.app/invite/CODE1234&amp;', 'CODE1234'],
        // Double-escaped: renderMarkdown escapes '&' again, so a literal
        // entity typed in a message arrives as "&amp;#x2F;".
        ['https://plexichat.app/invite/CODE1234&amp;#x2F;', 'CODE1234'],
        // Wrappers from a blockquote / code span still read as the code.
        ['&gt; https://plexichat.app/invite/CODE1234', 'CODE1234'],
        ['> https://plexichat.app/invite/CODE1234', 'CODE1234'],
        ['&gt; CODE1234', 'CODE1234'],
        ['`https://plexichat.app/invite/CODE1234`', 'CODE1234'],
        ['`CODE1234`', 'CODE1234'],
        // Markdown backslash escapes from a copied source document.
        ['https:\\/\\/plexichat.app\\/invite\\/CODE1234', 'CODE1234'],
        ['https://plexichat.app/invite/CODE\\_1234', 'CODE_1234'],
        ['CODE\\-1234', 'CODE-1234'],
        ['https://plexichat.app/invite/CODE1234\\', 'CODE1234'],
        // A real query is still prose, and Cf chars still strip first.
        ['https://plexichat.app/invite/CODE1234?x=1&amp;y=2', 'CODE1234'],
        ['https://plexichat.app/invite/CO\u200bDE1234&#x2F;', 'CODE1234'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('encoded and escaped forms share the bare code dead-invite park', () => {
    resetDeadInviteParking();
    try {
        parkDeadInvite('deadCode1', 'This invite has expired.');
        for (const form of [
            'https:&#x2F;&#x2F;plexichat.app&#x2F;invite&#x2F;deadCode1',
            'https://plexichat.app/invite/deadCode1&#x2F;',
            'https://plexichat.app/invite/deadCode1&amp;ref=x',
            'https:\\/\\/plexichat.app\\/invite\\/deadCode1',
            '`https://plexichat.app/invite/deadCode1`',
            '&gt; https://plexichat.app/invite/deadCode1',
        ]) {
            assert.equal(isDeadInviteParked(form), true, `parked form ${JSON.stringify(form)}`);
        }
        assert.equal(isDeadInviteParked('freshCode2&#x2F;'), false,
            'entities alone never park a fresh code');
    } finally {
        resetDeadInviteParking();
    }
});

test('a numeric-entity invite in a message probes and embeds the bare code', async () => {
    const probes = [];
    win.PlexiAPI = {
        getInvite: async (code) => {
            probes.push(code);
            return { server_name: 'Srv', server_id: 's9', member_count: 3 };
        },
    };
    win.joinServer = async () => true;
    win.showToast = () => {};

    const host = win.document.createElement('div');
    host.innerHTML = MessageParser.renderMessageContent('join https://plexichat.app/invite/CODE1234&#x2F;');
    win.document.body.appendChild(host);
    await tick();

    assert.deepEqual(probes, ['CODE1234'], 'the entity tail does not ride into the probe');
    assert.equal(host.innerHTML.includes('data-invite-code="CODE1234"'), true,
        'the invite embed renders for the decoded code');
    host.remove();
});

for (const [label, handleInviteCode] of [
    ['server-actions.js', handleFromActions],
    ['server-unread-create.js', handleFromParts],
]) {
    test(`${label}: an entity/backslash-escaped deep link probes and redeems the bare code`, async () => {
        const probes = [];
        const redeems = [];
        const api = {
            getInvite: async (code) => {
                probes.push(code);
                return { server_id: 's9', server_name: 'Team' };
            },
        };
        globalThis.PlexiAPI = api;
        win.PlexiAPI = api;
        globalThis.confirm = () => true;
        win.confirm = globalThis.confirm;
        win.joinServer = async (code) => { redeems.push(code); return { server_id: 's9' }; };
        win.showToast = () => {};
        resetDeadInviteParking();
        try {
            await handleInviteCode('https:&#x2F;&#x2F;plexichat.example&#x2F;invite&#x2F;CODE9');
            await handleInviteCode('https:\\/\\/plexichat.example\\/invite\\/CODE8');
            assert.deepEqual(probes, ['CODE9', 'CODE8'], 'probe uses the bare code');
            assert.deepEqual(redeems, ['CODE9', 'CODE8'], 'redeem uses the bare code');
        } finally {
            resetDeadInviteParking();
        }
    });
}

for (const [label, joinServer] of [
    ['server-actions.js', joinFromActions],
    ['server-membership.js', joinFromMembership],
]) {
    test(`${label}: joinServer sends the bare code for entity/backslash forms`, async () => {
        const sent = [];
        const api = {
            joinServer: async (code) => { sent.push(code); return { server_id: 's9' }; },
        };
        globalThis.PlexiAPI = api;
        win.PlexiAPI = api;
        win.showToast = () => {};
        win.loadServers = async () => {};
        win.selectServer = () => {};
        resetDeadInviteParking();
        try {
            const first = await joinServer('https:&#x2F;&#x2F;plexichat.example&#x2F;invite&#x2F;CODE7');
            assert.equal(first.server_id, 's9', 'numeric-entity link joins');
            const second = await joinServer('https:\\/\\/plexichat.example\\/invite\\/CODE6');
            assert.equal(second.server_id, 's9', 'backslash-escaped link joins');
            assert.deepEqual(sent, ['CODE7', 'CODE6'], 'both forms redeem the bare code');
        } finally {
            resetDeadInviteParking();
        }
    });
}
