/**
 * Markdown lists in messages must keep their bullets and numbers.
 *
 * renderMarkdown() emits plain `<ul>` / `<ol>` / `<li>` markup for message
 * content, but base/reset.css clears the UA markers for every list
 * (`ul, ol { list-style: none }`) because the app's navigation lists draw
 * their own affordances. features/messages.css only restored margins and
 * padding, so a rendered `- item` lost its bullet and `1. item` lost its
 * number in every theme -- an ordered list read as a run of paragraphs.
 * Restore the native marker per list type, scoped to `.message-text`.
 *
 * Static CSS assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../../src/css/features/messages.css');
const reset = read('../../src/css/base/reset.css');
const markdownJs = read('../../src/js/ui/markdown.js');

const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact `selector { ... }` rule (not a selector-list member). */
function blockFor(source, selector) {
    const plain = withoutComments(source);
    const marker = `\n${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the markdown renderer really emits ul/ol list markup', () => {
    assert.ok(
        markdownJs.includes('const renderList = (lvl) => `<${lvl.tag}>`'),
        'renderMarkdown builds <ul>/<ol> from the list tag, so the CSS must style both',
    );
});

test('the base reset is what clears list markers globally', () => {
    // Documents the dependency: if the reset stops clearing markers this
    // restoration becomes redundant (but harmless), and the reason changes.
    assert.match(
        withoutComments(reset),
        /ul,\s*ol\s*\{[^}]*list-style:\s*none\s*;/,
        'reset.css removes the UA markers for every list',
    );
});

test('markdown unordered lists restore bullet markers', () => {
    assert.match(
        blockFor(css, '.message-text ul'),
        /list-style:\s*disc\s*;/,
        'a markdown bullet list must render a marker, not bare text',
    );
});

test('markdown ordered lists restore numeric markers', () => {
    assert.match(
        blockFor(css, '.message-text ol'),
        /list-style:\s*decimal\s*;/,
        'a markdown numbered list must render its number',
    );
});

test('the marker fix is scoped to message content and keeps the indent', () => {
    const shared = withoutComments(css);
    // No global re-enable: the app's navigation lists stay markerless.
    assert.doesNotMatch(
        shared,
        /(^|\n)\s*ul\s*,\s*ol\s*\{[^}]*list-style:\s*(disc|decimal)/,
        'markers must not be re-enabled globally',
    );
    const indent = /\.message-text ul,\s*\.message-text ol\s*\{([^}]*)\}/.exec(shared);
    assert.ok(indent, 'expected the shared markdown list spacing rule');
    assert.match(indent[1], /padding-inline-start:\s*22px\s*;/, 'list indentation is unchanged and follows the writing direction');
    assert.doesNotMatch(indent[1], /list-style:\s*none\s*;/, 'the shared rule must not disable markers');
});
