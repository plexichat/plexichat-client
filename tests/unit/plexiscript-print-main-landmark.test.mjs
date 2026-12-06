// Attribute/scalar regression: the PlexiScript print view writes a brand-new
// document body with document.write(), so it must expose its own main landmark
// (there is no surrounding app shell to provide one). Mirrors the PlexiScribe
// and PlexiSum print-landmark regressions. Reads source text only -- no DOM
// construction and no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscript/toolbar.js', import.meta.url), 'utf8');

function printRegion() {
    const start = SRC.indexOf('$(MODAL_ID + "-print").addEventListener');
    assert.notEqual(start, -1, 'PlexiScript print handler must exist');
    const end = SRC.indexOf('$(MODAL_ID + "-toggle-lines").addEventListener', start);
    assert.ok(end > start, 'print handler region must be delimited');
    return SRC.slice(start, end);
}

test('PlexiScript print view body opens with a main landmark', () => {
    const region = printRegion();
    const m = region.match(
        /win\.document\.write\("<\/head><body>([^"]*)" \+ escapeHtmlText\(content\) \+ "([^"]*)<\/body><\/html>"\)/,
    );
    assert.ok(m, 'print view must write a full document body via document.write');
    assert.match(
        m[1],
        /^<(?:main\b|[^>]*\brole="main")/,
        'the written body must open with <main> or an element carrying role="main"',
    );
    assert.match(
        m[2],
        /^<\/pre><\/main>$/,
        'the main landmark must wrap the printed <pre> content',
    );
});

test('PlexiScript print view keeps exactly one main landmark', () => {
    const region = printRegion();
    assert.equal((region.match(/<main\b/g) || []).length, 1, 'exactly one opening main tag');
    assert.equal((region.match(/<\/main>/g) || []).length, 1, 'exactly one closing main tag');
    assert.equal(/\brole="main"/.test(region), false, 'no second role-based main landmark');
});
