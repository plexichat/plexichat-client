/**
 * WCAG 1.4.10 reflow guard for message-search result author names.
 *
 * renderSearchResults() (message-ui.js) writes msg.author_username /
 * msg.author_name verbatim into a `.search-author` span. That span is the
 * first child of `.search-result-header`, a plain flex row with no shrink
 * constraint on the item. A long unbroken handle (a single token with no
 * spaces) had a min-content width equal to the whole string, so it refused to
 * shrink, widened the row past the 90vw search modal and pushed the
 * `.search-meta` / `.search-time` siblings into the modal's horizontal
 * overflow -- clipped at ~320px (WCAG 1.4.10). The span had no CSS rule
 * beyond font tokens.
 *
 * Fix: give the flex item `min-width: 0` plus single-line ellipsis so it
 * shrinks inside the existing row. The header layout, gap, metadata and
 * timestamp are untouched. Read the sources directly -- scalar/string
 * assertions only, no happy-dom DOM construction or deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMessageUiSource } from './helpers/message-ui-source.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/voice.css');
const ui = readMessageUiSource();
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return plain.slice(open + 1, close);
}

const header = blockFor('.search-result-header');
const author = blockFor('.search-author');
const meta = blockFor('.search-modal-content .search-meta');
const time = blockFor('.search-time');

test('search results render the user-supplied author in a flex header row', () => {
    assert.match(ui, /class="search-author">\$\{escapeHtml\(msg\.author_username \|\| msg\.author_name/,
        'message-ui.js renders the author name into .search-author');
    assert.match(header, /display:\s*flex\s*;/, 'the header is a flex row');
    assert.match(header, /gap:\s*var\(--space-sm\)\s*;/, 'header gap token is unchanged');
});

test('the author flex item shrinks below an unbreakable handle and ellipsizes', () => {
    assert.match(author, /min-width:\s*0\s*;/, 'flex item must shrink below its min-content width');
    assert.match(author, /overflow:\s*hidden\s*;/, 'clip the overlong glyphs');
    assert.match(author, /text-overflow:\s*ellipsis\s*;/, 'mark the clipped tail');
    assert.match(author, /white-space:\s*nowrap\s*;/, 'keep the one-line header row');
});

test('sibling metadata and timestamp keep their row placement and tokens', () => {
    assert.match(meta, /margin-left:\s*auto\s*;/, 'metadata still sits at the row end');
    assert.match(time, /font-size:\s*var\(--text-2xs\)\s*;/, 'timestamp token is unchanged');
});

test('the fix is geometry-only and keeps the author ink tokens', () => {
    assert.match(author, /font-weight:\s*600\s*;/, 'author weight unchanged');
    assert.match(author, /color:\s*var\(--text-primary\)\s*;/, 'author ink token unchanged');
    assert.match(author, /font-size:\s*0\.8125rem\s*;/, 'author size unchanged');
    assert.doesNotMatch(author, /width:\s*\d+px\s*;/, 'no new magic pixel width');
});
