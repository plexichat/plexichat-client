// WCAG 3.3.2 / 4.1.2 regression: the Create Poll dialog's #poll-question input
// is natively `required` but did not expose that requiredness to assistive
// technology via aria-required="true". Scalar source-attribute assertions only
// -- no happy-dom DOM instantiation or deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');

/** Source text of the first input carrying the given id. */
function fieldTag(src, id) {
    const m = src.match(new RegExp('<input\\b[^>]*\\bid="' + id + '"[^>]*>', 'i'));
    return m ? m[0] : '';
}

const tag = fieldTag(SRC, 'poll-question');

test('poll-question keeps its native required + maxlength contract', () => {
    assert.ok(tag, 'expected #poll-question input in src/app.html');
    assert.match(tag, /\brequired(?=\s|\/>|>)/i, 'field must remain natively required');
    assert.match(tag, /\bmaxlength\s*=\s*"255"/i, 'maxlength must stay at 255');
    assert.match(tag, /\btype\s*=\s*"text"/i, 'input type must stay text');
});

test('poll-question exposes requiredness to assistive tech', () => {
    assert.match(tag, /\baria-required\s*=\s*"true"/i,
        'a natively required field must also carry aria-required="true"');
});

test('poll-question has exactly one aria-required attribute', () => {
    assert.equal((tag.match(/\baria-required\s*=/gi) || []).length, 1,
        'exactly one aria-required attribute must be present');
});

test('the requiredness fix preserves the poll question field contract', () => {
    assert.match(tag, /\bid="poll-question"/i, 'id preserved');
    assert.match(tag, /placeholder="What is your question\?"/i, 'placeholder preserved');
    assert.match(tag, /class="form-input"/i, 'styling class preserved');
});
