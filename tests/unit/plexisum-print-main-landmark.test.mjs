// Attribute/scalar regression: PlexiSum's standalone print document replaces a
// brand-new document body via document.write(), so it must expose its own main
// landmark (there is no surrounding app shell to provide one). Reads source
// text only — no DOM construction and no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url), 'utf8');

function buildPrintDocumentRegion() {
    const start = SRC.indexOf('export function buildPrintDocument(');
    assert.notEqual(start, -1, 'buildPrintDocument must exist');
    const end = SRC.indexOf('export function installDataPanels', start);
    assert.ok(end > start, 'buildPrintDocument region must be delimited');
    return SRC.slice(start, end);
}

test('PlexiSum print document body declares a main landmark', () => {
    const region = buildPrintDocumentRegion();
    const m = region.match(/<\/head><body>([^\n]*)<div class="print-scale">/);
    assert.ok(m, 'print document must write a full document body via document.write');
    assert.match(
        m[1],
        /^<(?:main\b|div\b[^>]*\brole="main")[^>]*>$/,
        'the written body must open with <main> or an element carrying role="main"',
    );
    assert.match(
        region,
        /<div class="print-scale">\$\{sections\}<\/div><\/main>/,
        'the main landmark must wrap all printed content',
    );
});
