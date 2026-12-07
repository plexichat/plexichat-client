// Attribute/scalar regression: the whiteboard "Print" (PDF) export writes a
// brand-new popup document body with document.write(), so it must expose its
// own main landmark (there is no surrounding app shell to provide one).
// Mirrors the PlexiScript / PlexiScribe / PlexiSum print-landmark regressions.
// Reads source text only -- no DOM construction and no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/whiteboard/io.js', import.meta.url), 'utf8');

function printDocumentRegion() {
    const start = SRC.indexOf('function exportWhiteboardPDF(');
    assert.notEqual(start, -1, 'exportWhiteboardPDF must exist');
    const end = SRC.indexOf('function exportWhiteboardSVG(', start);
    assert.ok(end > start, 'print export region must be delimited');
    return SRC.slice(start, end);
}

test('whiteboard print view body opens with a main landmark', () => {
    const region = printDocumentRegion();
    const bodyWrite = region.match(/win\.document\.write\("<\/head><body>([^;]*)<\/body><\/html>"\);/);
    assert.ok(bodyWrite, 'print view must write the document body via document.write');
    assert.match(
        bodyWrite[1],
        /^<main\b[^>]*>/,
        'the written body must open with a <main> landmark',
    );
});

test('whiteboard print view keeps exactly one main landmark around the snapshot', () => {
    const region = printDocumentRegion();
    assert.equal((region.match(/<main\b/g) || []).length, 1, 'exactly one opening main tag');
    assert.equal((region.match(/<\/main>/g) || []).length, 1, 'exactly one closing main tag');
    assert.equal(/\brole="main"/.test(region), false, 'no second role-based main landmark');
    assert.match(region, /<body><main><img/, 'main must open immediately around the snapshot image');
    assert.match(region, /<\/main><\/body>/, 'main must close at the end of the document body');
});
