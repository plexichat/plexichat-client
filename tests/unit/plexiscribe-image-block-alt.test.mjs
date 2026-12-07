/**
 * PlexiScribe image blocks with no author-provided alt used to render an
 * <img> with no `alt` attribute at all. A document image is content, not
 * decoration, so it must always expose a non-empty accessible name.
 *
 * Scalar attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { createEditor } = await import('../../src/js/plexiscribe/editor.js');

function renderImage(block) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    createEditor(container, { blocks: [block] });
    const img = container.querySelector('.plexiscribe-image-block img');
    assert.ok(img, 'the image block renders an <img>');
    return img;
}

test('image block with no explicit alt still exposes a non-empty alt attribute', () => {
    const img = renderImage({
        id: 'b1', type: 'image', src: 'https://example.com/a.png', alt: '', caption: '',
    });
    assert.equal(img.hasAttribute('alt'), true, 'the <img> must carry an alt attribute');
    assert.equal((img.getAttribute('alt') || '').trim().length > 0, true,
        'an informative document image must not have empty alt text');
});

test('an explicit image-block alt is preserved verbatim', () => {
    const img = renderImage({
        id: 'b2', type: 'image', src: 'https://example.com/b.png', alt: 'A red bicycle', caption: '',
    });
    assert.equal(img.getAttribute('alt'), 'A red bicycle');
});

test('the caption serves as alt when the block has no explicit alt', () => {
    const img = renderImage({
        id: 'b3', type: 'image', src: 'https://example.com/c.png', alt: '', caption: 'Team offsite',
    });
    assert.equal(img.getAttribute('alt'), 'Team offsite');
});
