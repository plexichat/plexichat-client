/**
 * Inline image URLs in messages were rendered as a link whose only content was
 * an `<img alt="Image">`. "Image" is a label, not a description: assistive tech
 * announced a link called just "Image", with no hint of what it opened.
 *
 * Scalar source-contract check, in the same style as the other visual/a11y
 * pins: inspect the rendered attribute list only. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
    new URL('../../src/js/modules/messages/message-parser.js', import.meta.url),
    'utf8',
);

/** Attribute list of the inline attachment preview <img>. */
function inlineImageAttributes(source) {
    const line = source.split('\n').find((l) => l.includes('attachment attachment-image inline-image'));
    assert.ok(line, 'expected an inline-image template in message-parser.js');
    const match = /<img([^>]*)>/.exec(line);
    assert.ok(match, 'expected an <img> in the inline-image template');
    return match[1];
}

test('inline image preview exposes a meaningful accessible name', () => {
    const attrs = inlineImageAttributes(SOURCE);
    assert.match(attrs, /\balt\s*=\s*"/, 'the preview must expose an alt attribute');
    assert.doesNotMatch(attrs, /\balt\s*=\s*"(?:image|photo|picture|icon|preview)"/i,
        'a bare generic noun is not an accessible name');
    assert.match(attrs, /\balt="Open attached image in new tab"/,
        'the alt must describe the action of the link that wraps the preview');
});
