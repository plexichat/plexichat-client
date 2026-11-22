// Usability regression: a received message attachment must show its size/type
// before the user commits to a download.
//
// The upload path builds each attachment with `size` (and `content_type`):
//   listeners-composer.js -> { filename, content_type, size, url, hash, ... }
// and the composer preview already renders a `.file-size` line. The message
// renderer, however, called `renderAttachment(att.filename, att.url, att.hash)`
// and never forwarded `att.size`, so the rendered footer carried only the bare
// filename -- no idea whether a file was 2 KB or 2 GB until after clicking it.
//
// These are scalar/string assertions over the renderer's own HTML output (plus
// one source-level pin of the call site); no happy-dom DOM deep-diffing.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const CLIENT = new URL('../../', import.meta.url);

// Minimal browser stand-ins so message-renderer.js can be imported. Assertions
// below never inspect DOM objects -- happy-dom is only a module bootstrap.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.getAvatarColor = () => '#5865f2';
window.getAvatarColor = globalThis.getAvatarColor;
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.renderMarkdown = (text) => `<p>${String(text ?? '')}</p>`;
globalThis.AppState = {
    currentServer: null,
    currentUser: { id: 'u1' },
    servers: [],
    messages: {},
};
window.AppState = globalThis.AppState;

await import('../../src/js/modules/messages/message-renderer.js');
const MessageRenderer = window.MessageRenderer;
globalThis.MessageRenderer = MessageRenderer;

const SRC = fs.readFileSync(
    new URL('src/js/modules/messages/message-renderer.js', CLIENT),
    'utf8',
);

test('message render call site forwards the attachment size to the renderer', () => {
    assert.match(
        SRC,
        /this\.renderAttachment\(att\.filename,\s*att\.url,\s*att\.hash,\s*att\.size\)/,
        'renderAttachment must receive att.size so a received file can show its size',
    );
});

test('rendered attachment shows a human-readable size and type before download', () => {
    const html = MessageRenderer.renderAttachment(
        'quarterly-report.pdf',
        'https://cdn.example.com/quarterly-report.pdf',
        null,
        2411724, // 2.3 MiB
    );
    assert.match(html, /class="attachment-meta"/, 'a metadata hint is rendered');
    assert.match(html, /2\.3 MB/, 'byte count is shown in human-readable form');
    assert.match(html, /PDF/, 'file type derived from the extension is shown');
});

test('generic file attachments also expose size/type metadata', () => {
    const html = MessageRenderer.renderAttachment(
        'dataset.zip',
        'https://cdn.example.com/dataset.zip',
        null,
        512000, // 500.0 KB
    );
    assert.match(html, /class="attachment-meta"/);
    assert.match(html, /500\.0 KB/);
    assert.match(html, /ZIP/);
});

test('a type-only hint still renders (and never NaN) when size is absent', () => {
    // Legacy messages predate the `size` field; the extension alone still tells
    // the user what kind of file they are about to download.
    const html = MessageRenderer.renderAttachment(
        'legacy.txt',
        'https://cdn.example.com/legacy.txt',
    );
    assert.match(html, /class="attachment-meta"/, 'type hint is present');
    assert.match(html, /TXT/, 'extension is used as the type label');
    assert.doesNotMatch(html, /NaN|undefined/, 'missing size never leaks garbage');
    assert.doesNotMatch(html, /\d+(\.\d+)? (B|KB|MB)</, 'no fabricated size is shown');
});

test('metadata value is HTML-escaped before reaching the footer', () => {
    const html = MessageRenderer.renderAttachment(
        'notes.x<y>',
        'https://cdn.example.com/notes.bin',
        null,
        1024,
    );
    assert.match(html, /class="attachment-meta"/);
    assert.match(html, /X&lt;Y&gt;/, 'extension-derived type is entity-encoded');
    assert.doesNotMatch(html, /<y>/i, 'filename-derived type text cannot inject markup');
});
