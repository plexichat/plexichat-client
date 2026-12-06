/**
 * WCAG 1.4.10 reflow guard for the artifact-card footer row.
 *
 * `.artifact-card-footer` is a `space-between` flex row holding the
 * server-supplied author name (`.artifact-card-author`) followed by the
 * timestamp (`.artifact-card-time`). `artifact.author_username` is escaped but
 * otherwise arbitrary and is typically one unbreakable token, so as a flex
 * child with the default `min-width: auto` the name fixed the row's
 * min-content width. At the 320px CSS width produced by 400% zoom the footer
 * outgrew `.artifact-card-body` and pushed the timestamp out of the card.
 *
 * Fix: let the author shrink and break anywhere, and stop the timestamp from
 * shrinking out. Scalar/attribute assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ARTIFACTS_CSS = fileURLToPath(new URL('../../src/css/features/artifacts.css', import.meta.url));
const ARTIFACTS_JS = fileURLToPath(new URL('../../src/js/artifacts.js', import.meta.url));
const css = fs.readFileSync(ARTIFACTS_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('artifact card footer stays a gap-spaced space-between flex row', () => {
    const footer = blockFor('.artifact-card-footer');
    assert.match(footer, /display:\s*flex\b/, 'author + timestamp stay a flex row');
    assert.match(footer, /justify-content:\s*space-between\b/, 'row keeps its spaced layout');
    assert.match(footer, /gap:\s*8px\b/, 'row keeps its token-backed gap');
});

test('artifact card author can shrink below its min-content word', () => {
    const author = blockFor('.artifact-card-author');
    assert.match(author, /min-width:\s*0\b/, 'author flex child can shrink below its min-content width');
    assert.match(author, /overflow-wrap:\s*anywhere\b/, 'unbreakable username gets a wrap opportunity');
});

test('artifact card timestamp never shrinks out of the row', () => {
    const time = blockFor('.artifact-card-time');
    assert.match(time, /flex-shrink:\s*0\b/, 'timestamp remains visible beside a long author name');
});

test('live markup mounts the server username before the timestamp in the footer', () => {
    const js = fs.readFileSync(ARTIFACTS_JS, 'utf8');
    assert.ok(js.includes('class="artifact-card-footer"'), 'footer row is emitted in live JS');
    assert.ok(js.includes('artifact.author_username'), 'author value is server-controlled');
    assert.ok(js.includes('class="artifact-card-author">${escapeHtmlText(authorName)}</span>'), 'username is the author flex child');
    assert.ok(js.includes('class="artifact-card-time">'), 'timestamp is the sibling child');
});
