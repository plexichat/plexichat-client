// Attribute/scalar regression: the PlexiScribe print view writes a brand-new
// document body with document.write(), so it must expose its own main landmark
// (there is no surrounding app shell to provide one). Reads source text only —
// no DOM construction and no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscribe.js', import.meta.url), 'utf8');

function printDocumentRegion() {
    const start = SRC.indexOf('function printDocument(');
    assert.notEqual(start, -1, 'printDocument must exist');
    const end = SRC.indexOf('// ---- Collaboration', start);
    assert.ok(end > start, 'printDocument region must be delimited');
    return SRC.slice(start, end);
}

test('PlexiScribe print view body declares a main landmark', () => {
    const region = printDocumentRegion();
    const m = region.match(/win\.document\.write\("<\/head><body>([^"]*)"\s*\+\s*content\s*\+\s*"([^"]*)<\/body><\/html>"\)/);
    assert.ok(m, 'print view must write a full document body via document.write');
    assert.match(
        m[1],
        /^<(?:main\b|[^>]*\brole="main")/,
        'the written body must open with <main> or an element carrying role="main"',
    );
    assert.match(m[2], /^<\/main>$/, 'the main landmark must wrap all printed content');
});
