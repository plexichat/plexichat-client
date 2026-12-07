/**
 * Settings form invalid-state regression: a flagged field must carry a
 * non-colour shape cue, not just red error text. Scalar CSS/markup text
 * assertions only -- no happy-dom DOM construction or deep-diff.
 *
 * src/settings.html flags the feedback textarea with aria-invalid while
 * #feedback-error paints the message red. Before the fix the generic invalid
 * rule targeted `input` alone, so that textarea had no cue at all.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/components/inputs.css', import.meta.url);
const HTML_URL = new URL('../../src/settings.html', import.meta.url);

const css = readFileSync(CSS_URL, 'utf8');

/** Body of the grouped `.form-group input[aria-invalid='true'] ...` rule. */
function invalidRuleBody(source) {
    const m = /\.form-group input\[aria-invalid='true'\][\s\S]*?\{([\s\S]*?)\}/m.exec(source);
    assert.ok(m, 'expected the grouped .form-group invalid-state rule in inputs.css');
    return m[1];
}

test('invalid state covers inputs, textareas and selects', () => {
    for (const control of ['input', 'textarea', 'select']) {
        const selector = `.form-group ${control}[aria-invalid='true']`;
        assert.ok(css.includes(selector), `missing invalid-state coverage for ${selector}`);
    }
});

test('invalid state carries a dashed non-colour shape cue', () => {
    const body = invalidRuleBody(css);
    assert.match(body, /outline:\s*1px dashed var\(--error\)\s*;/,
        'a dashed outline makes the state perceivable without colour');
    assert.match(body, /outline-offset:\s*1px\s*;/, 'offset keeps the outline clear of the field edge');
    assert.match(body, /border-color:\s*var\(--error\)\s*;/, 'keep the existing themed error border');
});

test('the settings feedback field is a textarea driven by red error text', () => {
    const html = readFileSync(HTML_URL, 'utf8');
    const form = /<form id="feedback-form"[\s\S]*?<\/form>/.exec(html);
    assert.ok(form, 'expected the feedback form in src/settings.html');
    assert.match(form[0], /<textarea\b[^>]*id="feedback-content"[^>]*>/,
        'the flagged control is a textarea, not an input');
    assert.match(form[0], /<div\b[^>]*class="error-message"[^>]*id="feedback-error"/,
        'the message is the red .error-message node');
});

test('invite copy-group layout rules remain intact', () => {
    for (const selector of [
        '.copy-input-group {',
        '.copy-input-group .form-input {',
        '.copy-input-group .btn {',
    ]) {
        assert.ok(css.includes(selector), `UI-4 copy rule ${selector} must stay intact`);
    }
});
