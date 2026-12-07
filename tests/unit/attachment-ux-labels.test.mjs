// Usability/a11y regression for attachment labels. Assertions are scalar string
// and attribute checks over the renderers' own output; happy-dom is only a
// module bootstrap, never deep-diffed.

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
globalThis.AppState = {
    currentServer: null,
    currentUser: { id: 'u1' },
    servers: [],
    messages: {},
    maxFileSizeMB: 10,
    pendingAttachments: [],
};
window.AppState = globalThis.AppState;
URL.createObjectURL = () => 'blob:preview';
URL.revokeObjectURL = () => {};

await import('../../src/js/modules/messages/message-renderer.js');
const attachments = await import('../../src/js/app/attachments.js');
const MessageRenderer = window.MessageRenderer;
globalThis.MessageRenderer = MessageRenderer;

const RENDERER_SRC = fs.readFileSync(
    new URL('src/js/modules/messages/message-renderer.js', CLIENT), 'utf8',
);
const ATTACH_SRC = fs.readFileSync(
    new URL('src/js/app/attachments.js', CLIENT), 'utf8',
);

function anchorTag(html, className) {
    const match = html.match(new RegExp(`<a [^>]*class="[^"]*${className}[^"]*"[^>]*>`));
    return match ? match[0] : '';
}

test('image preview link names the file and the new-tab action', () => {
    const html = MessageRenderer.renderAttachment(
        'photo.png', 'https://cdn.example.com/photo.png', null, 2048,
    );
    const preview = anchorTag(html, 'attachment-preview-link');
    assert.ok(preview, 'image attachment emits a preview link');
    assert.match(preview, /target="_blank"/, 'preview opens in a new tab');
    assert.match(preview, /rel="noopener noreferrer"/, 'opener is severed');
    assert.match(preview, /aria-label="Preview photo\.png in a new tab"/,
        'link accessible name states both the file and the new-tab action');
    assert.match(html, /alt="photo\.png"/, 'the image keeps its filename alt text');
});

test('preview label helper is pure and attribute-escapes a hostile filename', () => {
    const helper = RENDERER_SRC.slice(
        RENDERER_SRC.indexOf('function attachmentPreviewLabel('),
        RENDERER_SRC.indexOf('function attachmentPreviewLabel(') + 350,
    );
    assert.doesNotMatch(helper, /window\.|\bglobalThis\.|\slet\s|\svar\s/,
        'helper derives its name only from its argument');
    const html = MessageRenderer.renderAttachment(
        'evil"><img src=x>.png', 'https://cdn.example.com/x.png',
    );
    const preview = anchorTag(html, 'attachment-preview-link');
    assert.match(preview, /aria-label="Preview evil&quot;&gt;&lt;img src=x&gt;\.png in a new tab"/);
    assert.doesNotMatch(preview, /<img/i, 'filename cannot inject markup into the link');
});

test('pending chips expose filename and readable size on their remove buttons', () => {
    const input = window.document.createElement('div');
    input.id = 'message-input-container';
    window.document.body.appendChild(input);
    globalThis.AppState.pendingAttachments = [
        { name: 'photo.png', size: 2411724, type: 'image/png' },
        { name: 'notes.txt', size: 512, type: 'text/plain' },
    ];
    attachments.renderAttachmentPreviews();
    const chips = window.document.getElementById('attachment-preview-container').innerHTML;
    assert.match(chips, /aria-label="Remove photo\.png \(2\.3 MB\)"/,
        'image chip remove button names the file and its size');
    assert.match(chips, /aria-label="Remove notes\.txt \(512 B\)"/,
        'non-image chip remove button names the file and its size');
    assert.equal((chips.match(/class="remove-attachment"/g) || []).length, 2,
        'both chip variants keep a remove control');
    assert.match(chips, /type="button" data-remove-index="0"/,
        'remove control is a native button, so Enter/Space activates it');
});

test('remove label helper is pure and no chip ships an unnamed remove button', () => {
    const helperStart = ATTACH_SRC.indexOf('export function removeAttachmentLabel(');
    const helper = ATTACH_SRC.slice(
        helperStart,
        ATTACH_SRC.indexOf('\n}\n', helperStart) + 3,
    );
    assert.doesNotMatch(helper, /window\.|\bglobalThis\.|\slet\s|\svar\s/,
        'helper derives its name only from its arguments');
    assert.doesNotMatch(ATTACH_SRC, /aria-label="Remove attachment">&times;/,
        'the generic, filename-less button template is gone');
    assert.equal(
        (ATTACH_SRC.match(/aria-label="\$\{escapeAttribute\(removeAttachmentLabel\(file\.name, file\.size\)\)\}"/g) || []).length,
        2,
        'image and non-image templates both use the labelled button',
    );
});
