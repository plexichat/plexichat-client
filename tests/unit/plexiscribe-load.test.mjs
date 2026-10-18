import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const { loadFromPlexiscribe } = await import('../../src/js/plexiscribe/document.js');

test('loads template shape (raw top-level content_html)', async () => {
    const { doc } = await loadFromPlexiscribe({
        content_html: '<h1>Meeting notes</h1><p>Agenda item</p>',
    });
    assert.ok(Array.isArray(doc.blocks));
    assert.equal(doc.blocks[0].type, 'heading1');
    assert.equal(doc.blocks[0].content, 'Meeting notes');
});

test('loads editor create shape (serialized document with content_html)', async () => {
    const serialized = JSON.stringify({
        version: 1,
        metadata: { author_id: '', author_name: '', word_count: 0 },
        document: { content_html: '<p>Hello</p>' },
        media: [],
    });
    const { doc } = await loadFromPlexiscribe(serialized);
    assert.equal(doc.blocks[0].type, 'paragraph');
    assert.equal(doc.blocks[0].content, 'Hello');
});

test('loads editor save shape (serialized document with content_xml)', async () => {
    const serialized = JSON.stringify({
        version: 1,
        document: {
            content_xml: '<?xml version="1.0" encoding="UTF-8"?><document><p>From XML</p></document>',
            content_html: '<p>From XML</p>',
        },
    });
    const { doc } = await loadFromPlexiscribe(serialized);
    assert.equal(doc.blocks[0].type, 'paragraph');
    assert.equal(doc.blocks[0].content, 'From XML');
});

test('loads classic blocks shape', async () => {
    const { doc } = await loadFromPlexiscribe({
        document: { blocks: [{ type: 'paragraph', content: 'blocks', styles: {} }] },
    });
    assert.equal(doc.blocks[0].content, 'blocks');
});

test('malformed input degrades to an empty document', async () => {
    const { doc } = await loadFromPlexiscribe('{not json');
    assert.deepEqual(doc.blocks, []);
});
