// Attribute/scalar regression: the PlexiScribe "Export as HTML" fallback writes
// a brand-new standalone document (document.html) with no surrounding app
// shell, so it must expose its own main landmark. The print view already does;
// the HTML export path did not. Reads source text only — no DOM construction
// and no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscribe.js', import.meta.url), 'utf8');

function htmlExportDocument() {
    const start = SRC.indexOf('case "html":');
    assert.notEqual(start, -1, 'clientSideExport must expose an html branch');
    const end = SRC.indexOf('case "md":', start);
    assert.ok(end > start, 'html branch must be delimited by the md branch');
    const branch = SRC.slice(start, end);
    const m = branch.match(/downloadBlob\(([\s\S]*?),\s*["']document\.html["']/);
    assert.ok(m, 'html export must download a standalone document.html');
    return m[1];
}

test('PlexiScribe HTML export document opens <body> with a main landmark', () => {
    const doc = htmlExportDocument();
    assert.match(
        doc,
        /<\/head><body><main>/,
        'the exported document body must open with a <main> landmark',
    );
});

test('PlexiScribe HTML export wraps all exported content in the main landmark', () => {
    const doc = htmlExportDocument();
    assert.match(
        doc,
        /<\/main><\/body><\/html>/,
        'the main landmark must close at the end of the exported document body',
    );
});

test('PlexiScribe HTML export exposes exactly one main landmark', () => {
    const doc = htmlExportDocument();
    assert.equal((doc.match(/<main\b/g) || []).length, 1, 'exactly one opening main tag');
    assert.equal((doc.match(/<\/main>/g) || []).length, 1, 'exactly one closing main tag');
    assert.equal(/\brole\s*=\s*["']main["']/.test(doc), false, 'no second role-based main landmark');
});
