/**
 * The whiteboard "Print" export writes a standalone popup document whose sole
 * body content is a single <img> of the board snapshot. That image is the page
 * content a reader is being shown, not a decorative flourish -- yet the tag
 * carried no `alt` attribute at all, so the printed page had no accessible
 * name. Every other user-facing <img> in the client already carries an alt
 * (or an intentional alt="" for a decorative image with adjacent text).
 *
 * Scalar source-contract check, in the same style as the other visual pins:
 * the print <img> must carry a non-empty, escaped alt attribute. No DOM
 * deep-diffing, no live-node formatting.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/js/whiteboard', import.meta.url)), 'io.js'),
    'utf8',
);

/** Attribute list of the print-window snapshot <img>. */
function printImageAttributes(source) {
    const match = /<body>(?:<main>)?<img([^>]*)>/.exec(source);
    assert.ok(match, 'expected a print-window <img> in whiteboard/io.js');
    return match[1];
}

test('whiteboard print snapshot image has an accessible name', () => {
    const attrs = printImageAttributes(SOURCE);
    assert.match(attrs, /\balt\s*=\s*['"]/, 'the print snapshot must expose an alt attribute');
    assert.match(
        attrs,
        /escapeHtmlText\(title\)/,
        'the alt must be the escaped whiteboard title, not a hard-coded empty value',
    );
});
