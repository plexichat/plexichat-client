import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// message-parser.js attaches itself to `window` at import time and reads
// `document` when polling, so the happy-dom globals must exist first.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = { currentServer: null, currentChannel: null };

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

// A resolved element used to call _cancelMediaRetryTimers(), which dropped
// every outstanding poll, so an attachment that rendered first silently
// cancelled the polls of the other attachments still waiting on the DOM.
test('resolving one attachment cancels only its own media poll', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    MessageParser._mediaRetryTimers = new Map();

    // Neither element exists yet, so both schedule a retry chain.
    MessageParser.loadSecureMedia('media-a', 'https://x/a.png', 'img');
    MessageParser.loadSecureMedia('media-b', 'https://x/b.png', 'img');
    assert.equal(MessageParser._mediaRetryTimers.size, 2);

    // Element A now exists; resolving it must leave B's poll alone.
    const elA = document.createElement('img');
    elA.id = 'media-a';
    document.body.appendChild(elA);
    window.PlexiAPI = { fetchMediaSecure: async () => ({ url: 'blob:a' }) };

    MessageParser.loadSecureMedia('media-a', 'https://x/a.png', 'img');

    assert.equal(MessageParser._mediaRetryTimers.size, 1, 'B keeps its pending poll');
    assert.ok(MessageParser._mediaRetryTimers.has('media-b'), 'only a is cancelled');
    t.mock.timers.reset();
});

test('a teardown still drops every outstanding media poll', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    MessageParser._mediaRetryTimers = new Map();

    MessageParser.loadSecureMedia('media-c', 'https://x/c.png', 'img');
    MessageParser.loadSecureMedia('media-d', 'https://x/d.png', 'img');
    assert.equal(MessageParser._mediaRetryTimers.size, 2);

    MessageParser._cancelMediaRetryTimers();
    assert.equal(MessageParser._mediaRetryTimers.size, 0);
    t.mock.timers.reset();
});
