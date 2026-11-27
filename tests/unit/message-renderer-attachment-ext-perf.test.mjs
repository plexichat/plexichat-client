// Scalar regression for the attachment-extension table hoist in MessageRenderer.
// renderAttachment() runs once per attachment on every message render (virtual
// list scroll, reconnect, thread open). Its five constant extension arrays used
// to be rebuilt on every call; they are now one lazily built, shared set whose
// lastIndex is not relevant (plain arrays, only .includes() is used). Counts,
// identity and classification only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser-shaped global: the module assigns window.MessageRenderer at
// import time and guards the rest behind typeof checks.
globalThis.window = globalThis.window || {};

const {
    MessageRenderer,
    getAttachmentExtSets,
    clearAttachmentExtSets,
    attachmentExtSetsStats,
} = await import('../../src/js/modules/messages/message-renderer.js');

test('extension tables are built once across many attachment renders', () => {
    clearAttachmentExtSets();
    assert.equal(attachmentExtSetsStats.builds, 0, 'tables start unbuilt after reset');

    const first = getAttachmentExtSets();
    assert.equal(attachmentExtSetsStats.builds, 1, 'first access builds the tables once');
    assert.deepEqual(first.image, ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg']);
    assert.deepEqual(first.pdf, ['pdf']);

    const names = ['photo.png', 'clip.webm', 'song.mp3', 'notes.md', 'report.pdf', 'archive.zip'];
    for (let i = 0; i < 2000; i += 1) {
        MessageRenderer.renderAttachment(names[i % names.length], 'https://cdn.example.com/f');
    }
    assert.equal(attachmentExtSetsStats.builds, 1,
        '2000 renderAttachment calls must not rebuild the extension tables');
    assert.equal(Object.is(getAttachmentExtSets(), first), true,
        'the exact same table set object is reused');
});

test('hoisted tables keep attachment classification identical across calls', () => {
    clearAttachmentExtSets();
    const image = MessageRenderer.renderAttachment('photo.png', 'https://cdn.example.com/photo.png');
    const video = MessageRenderer.renderAttachment('clip.webm', 'https://cdn.example.com/clip.webm');
    const audio = MessageRenderer.renderAttachment('song.mp3', 'https://cdn.example.com/song.mp3');
    const text = MessageRenderer.renderAttachment('notes.md', 'https://cdn.example.com/notes.md');
    const pdf = MessageRenderer.renderAttachment('report.pdf', 'https://cdn.example.com/report.pdf');
    const generic = MessageRenderer.renderAttachment('archive.zip', 'https://cdn.example.com/archive.zip');
    assert.match(image, /attachment-image/, 'image classification preserved');
    assert.match(video, /attachment-video/, 'video classification preserved');
    assert.match(audio, /attachment-audio/, 'audio classification preserved');
    assert.match(text, /attachment-text/, 'text classification preserved');
    assert.match(pdf, /attachment-pdf/, 'pdf classification preserved');
    assert.doesNotMatch(generic, /attachment-image|attachment-video|attachment-audio|attachment-text|attachment-pdf/,
        'unknown extension stays generic');
    assert.match(
        MessageRenderer.renderAttachment('photo.png', 'https://cdn.example.com/photo.png'),
        /attachment-image/,
        'repeat render is unaffected by shared tables',
    );
    assert.equal(attachmentExtSetsStats.builds, 1,
        'a mixed batch of attachment renders still builds only one table set');
});
