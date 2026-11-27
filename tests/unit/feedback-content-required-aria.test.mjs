// WCAG 3.3.2 / 4.1.2 regression: the Send Feedback form's #feedback-content
// textarea is natively `required` but did not expose that requiredness to
// assistive technology via aria-required="true". Scalar source-attribute
// assertions only -- no happy-dom DOM instantiation or deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

/** Source text of the first textarea carrying the given id. */
function fieldTag(src, id) {
    const m = src.match(new RegExp('<textarea\\b[^>]*\\bid="' + id + '"[^>]*>', 'i'));
    return m ? m[0] : '';
}

const tag = fieldTag(SRC, 'feedback-content');

test('feedback-content keeps its native required + minlength contract', () => {
    assert.ok(tag, 'expected #feedback-content textarea in src/settings.html');
    assert.match(tag, /\brequired(?=\s|\/>|>)/i, 'field must remain natively required');
    assert.match(tag, /\bminlength\s*=\s*"10"/i, 'minlength must stay at 10');
    assert.match(tag, /\bmaxlength\s*=\s*"2000"/i, 'maxlength must stay at 2000');
});

test('feedback-content exposes requiredness to assistive tech', () => {
    assert.match(tag, /\baria-required\s*=\s*"true"/i,
        'a natively required field must also carry aria-required="true"');
});

test('feedback-content has exactly one aria-required attribute', () => {
    assert.equal((tag.match(/\baria-required\s*=/gi) || []).length, 1,
        'exactly one aria-required attribute must be present');
});

test('the requiredness fix preserves the feedback field contract', () => {
    assert.match(tag, /\bid="feedback-content"/i, 'id preserved');
    assert.match(tag, /title="Enter your feedback \(10-2000 characters\)"/i,
        'visible helper tooltip preserved');
    assert.match(tag, /placeholder="Tell us what you think\.\.\."/i,
        'placeholder preserved');
});
