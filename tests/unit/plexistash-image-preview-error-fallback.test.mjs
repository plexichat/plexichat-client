import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderStashItemPreview } = await import(
    '../../src/js/suite/apps/plexistash/preview.js'
);

function ticketDeps(mediaUrl) {
    return {
        createTicket: async () => ({ ticket: 't1' }),
        redeemTicket: async () => ({ media_url: mediaUrl }),
    };
}

const item = {
    id: 7,
    item_type: 'file',
    title: 'photo.png',
    metadata: { content_type: 'image/png' },
};

test('broken image preview shows a fallback tile instead of vanishing', async () => {
    const node = await renderStashItemPreview(item, ticketDeps('https://cdn.example/t1.png'));
    assert.ok(node, 'safe URL renders an image preview');
    assert.equal(node.tagName, 'IMG');
    assert.equal(node.alt, 'photo.png');
    assert.match(node.src, /^https:\/\/cdn\.example\/t1\.png$/);

    // The caller appends the preview into its stage (viewer.js/workspace.js).
    const stage = document.createElement('div');
    stage.appendChild(node);
    assert.equal(stage.querySelector('img'), node, 'preview is mounted before the error');

    node.dispatchEvent(new window.Event('error'));

    assert.equal(stage.querySelector('img'), null, 'broken <img> must be gone');
    const fallback = stage.querySelector('.plexistash-preview-fallback');
    assert.ok(fallback, 'an error fallback tile must replace the broken image');
    assert.match(fallback.textContent, /Image preview unavailable/);
    assert.match(fallback.textContent, /Download/);
    const icon = fallback.querySelector('i');
    assert.equal(icon?.getAttribute('aria-hidden'), 'true', 'fallback icon stays decorative');
});

test('image preview source no longer silently removes the broken image', () => {
    const source = readFileSync(
        new URL('../../src/js/suite/apps/plexistash/preview.js', import.meta.url),
        'utf8',
    );
    assert.equal(source.includes("img.addEventListener('error', () => img.remove())"), false);
    assert.match(source, /fallbackTile\('Image preview unavailable/);
});

test('the preview fallback tile has visible styling', () => {
    const css = readFileSync(
        new URL('../../src/css/suite/plexistash.css', import.meta.url),
        'utf8',
    );
    const rule = css.match(/\.plexistash-preview-fallback\s*\{([\s\S]*?)\}/);
    assert.ok(rule, 'a .plexistash-preview-fallback rule must exist');
    assert.match(rule[1], /display:\s*flex\b/);
    assert.match(rule[1], /text-align:\s*center\b/);
});
