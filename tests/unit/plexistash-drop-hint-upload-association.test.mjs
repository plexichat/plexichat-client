// Accessibility regression (WCAG 1.3.1 / 4.1.2): the PlexiStash dashboard
// rendered a visible "Drop files to upload" hint on its drag-and-drop zone
// without an id, and the Upload trigger had no aria-describedby, so
// screen-reader users could not discover how to upload. The hint now carries
// an id and the Upload trigger references it.
// Scalar/source-attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
    'utf8',
);

function around(marker, after = 400) {
    const i = SRC.indexOf(marker);
    assert.notEqual(i, -1, `expected marker in source: ${marker}`);
    return SRC.slice(i, i + marker.length + after);
}

const uploadBlock = around("const upload = commandButton('Upload', 'upload-simple', onUpload, true)");
const hintBlock = around("const dropHint = document.createElement('div')");

test('Upload trigger references the visible drag-and-drop hint', () => {
    assert.match(uploadBlock, /commandButton\(\s*['"]Upload['"]/, 'Upload trigger is preserved');
    assert.match(
        uploadBlock,
        /upload\.setAttribute\(\s*['"]aria-describedby['"]\s*,\s*['"]plexistash-drop-hint['"]\s*\)/,
        'Upload trigger describes itself with the drop hint id',
    );
});

test('the referenced hint is the visible drop-zone instruction', () => {
    assert.match(hintBlock, /dropHint\.id\s*=\s*['"]plexistash-drop-hint['"]/, 'hint carries the referenced id');
    assert.match(hintBlock, /dropHint\.className\s*=\s*['"]plexistash-drop-hint['"]/, 'visible hint styling preserved');
    assert.match(hintBlock, /Drop files to upload/, 'visible instruction copy is retained');
});

test('the idref is single-sourced in the render path', () => {
    const idAssignments = SRC.match(/dropHint\.id\s*=\s*['"]plexistash-drop-hint['"]/g) || [];
    const references = SRC.match(/aria-describedby['"]\s*,\s*['"]plexistash-drop-hint['"]/g) || [];
    assert.equal(idAssignments.length, 1, 'exactly one hint id assignment');
    assert.equal(references.length, 1, 'exactly one aria-describedby reference');
});
