import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// message-parser.js attaches itself to `window` at import time and reads
// `document` during polling, so happy-dom globals must exist before import.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = { currentServer: null, currentChannel: null };

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

function mountAttachment(kind, filename, bare = false) {
    const wrapper = document.createElement('div');
    if (!bare) wrapper.className = `attachment attachment-${kind}`;
    const el = kind === 'text'
        ? document.createElement('pre')
        : document.createElement(kind === 'img' ? 'img' : kind);
    el.id = `media-error-${kind}-${Math.random().toString(36).slice(2, 9)}`;
    el.className = kind === 'text' ? 'text-preview-content' : 'attachment-preview loading';
    if (kind === 'text') el.textContent = 'Loading...';
    wrapper.appendChild(el);
    if (!bare) {
        const name = document.createElement('a');
        name.className = 'attachment-name';
        name.textContent = filename;
        wrapper.appendChild(name);
    }
    document.body.appendChild(wrapper);
    return { el, wrapper };
}

function secureUrl(kind) {
    return `https://cdn.example.test/${kind}/clip?token=SECRET_${kind}`;
}

for (const [kind, label] of [['video', 'video'], ['audio', 'audio'], ['text', 'text']]) {
    test(`${kind}: a returned secure-media error shows an accessible alert with the filename`, async () => {
        const filename = `${kind}-report.bin`;
        const { el, wrapper } = mountAttachment(kind, filename);
        const url = secureUrl(kind);
        window.PlexiAPI = { fetchMediaSecure: async () => ({ error: 'forbidden' }) };
        await MessageParser.loadSecureMedia(el.id, url, kind);

        const alerts = wrapper.querySelectorAll('.attachment-error');
        assert.equal(alerts.length, 1, 'exactly one error status is shown');
        assert.equal(alerts[0].getAttribute('role'), 'alert');
        assert.match(alerts[0].textContent, new RegExp(`Could not load ${label}\\b`));
        assert.ok(alerts[0].textContent.includes(filename), 'filename is shown');
        assert.ok(!alerts[0].textContent.includes(url), 'URL is not echoed');
        assert.ok(!alerts[0].textContent.includes('SECRET'), 'signed token is not echoed');
        wrapper.remove();
    });

    test(`${kind}: a thrown secure-media error is surfaced as well`, async () => {
        const filename = `${kind}-thrown.bin`;
        const { el, wrapper } = mountAttachment(kind, filename);
        window.PlexiAPI = { fetchMediaSecure: async () => { throw new Error('network down'); } };
        const originalError = console.error;
        console.error = () => {};
        try {
            await MessageParser.loadSecureMedia(el.id, secureUrl(kind), kind);
        } finally {
            console.error = originalError;
        }
        const alerts = wrapper.querySelectorAll('.attachment-error');
        assert.equal(alerts.length, 1);
        assert.equal(alerts[0].getAttribute('role'), 'alert');
        assert.ok(alerts[0].textContent.includes(filename));
        wrapper.remove();
    });

    test(`${kind}: a successful secure-media load renders without an error`, async () => {
        const { el, wrapper } = mountAttachment(kind, `${kind}-ok.bin`);
        window.PlexiAPI = {
            fetchMediaSecure: async () => ({
                url: 'blob:ok',
                blob: { text: async () => 'hello from file' },
            }),
        };
        await MessageParser.loadSecureMedia(el.id, secureUrl(kind), kind);
        assert.equal(wrapper.querySelectorAll('.attachment-error').length, 0);
        if (kind === 'text') {
            assert.ok(el.textContent.includes('hello from file'));
        } else {
            assert.ok(!el.classList.contains('loading'));
        }
        wrapper.remove();
    });
}

test('image failures use the same accessible alert mechanism', async () => {
    const { el, wrapper } = mountAttachment('img', 'photo.png');
    window.PlexiAPI = { fetchMediaSecure: async () => ({ error: 'gone' }) };
    await MessageParser.loadSecureMedia(el.id, secureUrl('img'), 'img');
    const alerts = wrapper.querySelectorAll('.attachment-error');
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].getAttribute('role'), 'alert');
    assert.match(alerts[0].textContent, /Could not load image/);
    assert.ok(alerts[0].textContent.includes('photo.png'));
    wrapper.remove();
});

test('an error still degrades gracefully without filename metadata', async () => {
    const { el, wrapper } = mountAttachment('audio', 'ignored', true);
    window.PlexiAPI = { fetchMediaSecure: async () => ({ error: 'gone' }) };
    await MessageParser.loadSecureMedia(el.id, secureUrl('bare'), 'audio');
    const alerts = wrapper.querySelectorAll('.attachment-error');
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].textContent, 'Could not load audio');
    assert.ok(!alerts[0].textContent.includes('SECRET'));
    wrapper.remove();
});
