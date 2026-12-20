/**
 * Forward Message dialog preview: `openForwardModal()` in forward.js emits an
 * unstyled `.feature-forward-preview` wrapper around `.feature-forward-msg`,
 * containing a `<strong>` author and `<p>` excerpt of the source message.
 * Neither class had a rule anywhere in the committed cascade, so the quote
 * rendered as browser-default text (UA paragraph margins, no themed plate,
 * no height cap): a long source message pushed the dialog actions off-screen.
 *
 * The fix gives the quote a token-backed plate with a themed accent rule, a
 * bounded scroll area, and themed author/body ink. Scalar CSS/JS text
 * assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const FORWARD = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/features/forward.js', import.meta.url)),
    'utf8',
);

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
    const start = CSS.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return CSS.slice(open + 1, close);
}

test('forward dialog emits both preview classes (non-vacuity)', () => {
    assert.match(FORWARD, /class="feature-forward-preview"/, 'preview wrapper emitted by modal markup');
    assert.match(FORWARD, /class="feature-forward-msg"/, 'quoted message emitted by preview markup');
    assert.match(CSS, /\.feature-forward-preview\s*\{/, 'wrapper must have a CSS rule');
    assert.match(CSS, /\.feature-forward-msg\s*\{/, 'quote must have a CSS rule');
});

test('quote is a token-backed plate with a themed accent rule', () => {
    const rule = blockStartingWith('.feature-forward-msg');
    assert.match(rule, /display:\s*flex\s*;/, 'author and body stack in a flex column');
    assert.match(rule, /flex-direction:\s*column\s*;/, 'vertical stack');
    assert.match(rule, /gap:\s*var\(--space-xs\)\s*;/, 'token-spaced gap');
    assert.match(rule, /padding:\s*var\(--space-sm\)\s+var\(--space-md\)\s*;/, 'token-backed padding');
    assert.match(rule, /background:\s*var\(--bg-secondary\)\s*;/, 'themed plate');
    assert.match(rule, /border:\s*1px solid var\(--border\)\s*;/, 'themed border');
    assert.match(rule, /border-inline-start:\s*3px solid var\(--accent\)\s*;/, 'themed quote accent follows the writing direction');
    assert.match(rule, /border-radius:\s*var\(--radius-md\)\s*;/, 'token-backed radius');
});

test('long source excerpts stay bounded and theme-aware', () => {
    const rule = blockStartingWith('.feature-forward-msg');
    assert.match(rule, /max-height:\s*8rem\s*;/, 'bounded quote height');
    assert.match(rule, /overflow-y:\s*auto\s*;/, 'long quotes scroll instead of pushing dialog actions');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'themed type scale');
    assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'themed leading');
    const p = blockStartingWith('.feature-forward-msg p');
    assert.match(p, /margin:\s*0\s*;/, 'no UA paragraph margins inside the plate');
    assert.match(p, /color:\s*var\(--text-secondary\)\s*;/, 'themed body ink');
    assert.match(p, /overflow-wrap:\s*anywhere\s*;/, 'unbreakable excerpt tokens wrap');
    const strong = blockStartingWith('.feature-forward-msg strong');
    assert.match(strong, /color:\s*var\(--text-primary\)\s*;/, 'themed author ink');
    assert.match(strong, /font-weight:\s*600\s*;/, 'author set apart from body');
    assert.doesNotMatch(
        rule + p + strong,
        /#[0-9a-fA-F]{3,8}\b|oklch\(|rgb\(/i,
        'quote plate stays theme-aware',
    );
});

test('message CSS siblings remain intact', () => {
    assert.match(blockStartingWith('.attachment-download-btn'), /display:\s*inline-flex\s*;/, 'download control preserved');
    assert.match(blockStartingWith('.last-read-divider'), /display:\s*flex\s*;/, 'last-read divider preserved');
});
