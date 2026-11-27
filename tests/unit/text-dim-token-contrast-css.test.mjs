/**
 * Suspended-account support line -- scalar CSS/JS text assertions only.
 *
 * src/js/ui/modal.js renders the follow-up to an account-suspension dialog
 * with an inline `color: var(--text-dim)`. The token was undeclared, so the
 * state had no themed ink of its own. base/typography.css now aliases it to
 * the existing --text-muted token. No DOM construction, no happy-dom deep
 * diff -- plain string / attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const typography = fs.readFileSync(
    new URL('../../src/css/base/typography.css', import.meta.url), 'utf8');
const modalJs = fs.readFileSync(
    new URL('../../src/js/ui/modal.js', import.meta.url), 'utf8');
const variables = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const withoutComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = withoutComments(typography);
    const marker = selector + ' {';
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, 'unbalanced CSS block for: ' + selector);
    return plain.slice(open + 1, close);
}

test('suspension support line still uses the --text-dim token in app JS', () => {
    assert.match(modalJs, /color:\s*var\(--text-dim\)\s*;/,
        'the JS emitter must actually consume the token (non-vacuity)');
});

test('typography.css declares a :root rule defining --text-dim', () => {
    const block = blockFor(':root');
    assert.match(block, /--text-dim:\s*var\(--text-muted\)\s*;/,
        'dimmed ink must alias the existing themed muted token');
});

test('the alias reuses an existing token and adds no bare colour', () => {
    assert.match(variables, /--text-muted\s*:/,
        '--text-muted must be an existing design-system token');
    const block = blockFor(':root');
    assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|oklch\(|\brgba?\(/i,
        'no hard-coded colour literal in the new rule');
});
