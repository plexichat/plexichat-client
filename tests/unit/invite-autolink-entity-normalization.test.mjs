// UX regression: an angle-bracket autolink never previewed in a message.
// renderMarkdown() escapes raw text before MessageParser's URL token runs, so
// `<https://.../invite/CODE1234>` reached the shared normalizer as
// `https://.../invite/CODE1234&gt;`. The token's character-class edge strip
// handles literal `<`/`>` wrappers (and documents <autolinks> as one of the
// forms it owns), but `&gt;` is letters glued to the code: the probe looked up
// `CODE1234&gt`, which never exists, so the placeholder stayed a dead link.
// normalizeInviteCode now decodes the four wrapper entities escapeHtml()
// emits before the strips run; none of them can occur in a token_urlsafe
// code. Scalar/attribute assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;
globalThis.getAvatarColor = () => '#5865f2';
win.getAvatarColor = globalThis.getAvatarColor;

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { normalizeInviteCode } = await import('../../src/js/modules/servers/join-button-feedback.js');

// renderMessageContent resolves a bare `renderMarkdown` global in the app.
globalThis.renderMarkdown = renderMarkdown;
win.renderMarkdown = renderMarkdown;

test('HTML-escaped wrappers normalize to the bare code', () => {
    const cases = [
        // The escaped close of an autolink rides on the URL token.
        ['https://plexichat.app/invite/CODE1234&gt;', 'CODE1234'],
        // Both autolink edges, and a wrapper pair around a bare code.
        ['&lt;https://plexichat.app/invite/CODE1234&gt;', 'CODE1234'],
        ['&quot;https://plexichat.app/invite/CODE1234&quot;', 'CODE1234'],
        ['&#39;CODE1234&#39;', 'CODE1234'],
        // A query is still prose after decoding, and Cf chars inside the
        // URL are still stripped before the match.
        ['&lt;https://plexichat.app/invite/CODE1234?ref=x&gt;', 'CODE1234'],
        ['&lt;https://plexichat.app/invite/CO\u200bDE1234&gt;', 'CODE1234'],
        // First link wins across escaped wrappers too.
        ['&lt;https://plexichat.app/invite/CODE1234&gt; &lt;https://plexichat.app/invite/CODE5678&gt;', 'CODE1234'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(normalizeInviteCode(input), expected, `normalize ${JSON.stringify(input)}`);
    }
});

test('an angle-bracket autolink probes and renders the bare invite code', async () => {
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
    host.innerHTML = MessageParser.renderMessageContent('join <https://plexichat.app/invite/CODE1234>');
    win.document.body.appendChild(host);
    await new Promise((resolve) => { setTimeout(resolve, 25); });

    assert.deepEqual(probes, ['CODE1234'], 'the escaped autolink wrapper does not ride into the probe');
    assert.equal(host.innerHTML.includes('data-invite-code="CODE1234"'), true,
        'the invite embed renders for the autolinked code');
});
