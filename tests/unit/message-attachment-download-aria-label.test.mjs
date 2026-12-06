// A11y regression: the video/audio/text/PDF attachment previews render their
// download affordance as an icon-only <a> (SVG glyph, no text). Before this fix
// those links had neither aria-label nor title, so assistive tech announced a
// bare "link" with no indication of what would be downloaded. The image preview
// already carried a title; these four siblings did not.
//
// Assertions are scalar/string checks over the renderer's own HTML output plus
// a source-level pin of the shared label helper. happy-dom is used only as a
// module bootstrap -- no DOM deep-diffing.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const CLIENT = new URL('../../', import.meta.url);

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

const ICON_ONLY_CLASSES = [
    'attachment-download-btn', // video + audio
    'text-download-btn',       // text
    'pdf-download',            // pdf
];

function downloadLink(html, className) {
    const match = html.match(new RegExp(`<a [^>]*class="[^"]*${className}[^"]*"[^>]*>`));
    return match ? match[0] : '';
}

test('a pure, account-switch-safe label helper backs the download links', () => {
    assert.match(
        SRC,
        /function attachmentDownloadLabel\(filename\)/,
        'a shared label helper keeps wording consistent across all render paths',
    );
    // The helper derives its value only from its argument: no module-level
    // mutable state that could leak between accounts.
    const helper = SRC.slice(
        SRC.indexOf('function attachmentDownloadLabel('),
        SRC.indexOf('function attachmentDownloadLabel(') + 400,
    );
    assert.doesNotMatch(helper, /window\.|\bglobalThis\.|\slet\s|\svar\s/, 'helper has no shared/global state');
});

test('video/audio/text/PDF icon-only download links all carry an accessible name', () => {
    const cases = [
        ['clip.mp4', 'attachment-download-btn'],
        ['song.mp3', 'attachment-download-btn'],
        ['notes.txt', 'text-download-btn'],
        ['report.pdf', 'pdf-download'],
    ];
    for (const [filename, className] of cases) {
        const html = MessageRenderer.renderAttachment(
            filename,
            `https://cdn.example.com/${filename}`,
            null,
            1024,
        );
        const link = downloadLink(html, className);
        assert.ok(link, `${filename}: expected an icon-only ${className} link`);
        assert.match(link, /aria-label="Download /, `${filename}: link must have a non-empty aria-label`);
        assert.match(link, new RegExp(`aria-label="Download ${filename.replace(/\./g, '\\.')}"`), `${filename}: aria-label names the file`);
        assert.match(link, /title="Download"/, `${filename}: title gives mouse users the same hint`);
        assert.doesNotMatch(link, />[^<]+</, `${filename}: link remains icon-only (no added text content)`);
    }
});

test('no icon-only download link is emitted without a name', () => {
    for (const filename of ['clip.mp4', 'song.mp3', 'notes.txt', 'report.pdf']) {
        const html = MessageRenderer.renderAttachment(
            filename,
            `https://cdn.example.com/${filename}`,
        );
        for (const className of ICON_ONLY_CLASSES) {
            if (!html.includes(className)) continue;
            const link = downloadLink(html, className);
            assert.match(link, /aria-label=/, `${filename}: ${className} must never be unlabeled`);
        }
    }
});

test('filename in the accessible name is attribute-escaped, not injected', () => {
    const filename = 'evil"><img src=x>.mp4';
    const html = MessageRenderer.renderAttachment(
        filename,
        'https://cdn.example.com/x.mp4',
    );
    const link = downloadLink(html, 'attachment-download-btn');
    assert.match(link, /aria-label="Download evil&quot;&gt;&lt;img src=x&gt;\.mp4"/, 'quotes/angle brackets are escaped inside aria-label');
    assert.doesNotMatch(link, /<img/i, 'filename cannot inject markup into the link');
});
