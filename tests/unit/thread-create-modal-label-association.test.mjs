/**
 * A11y regression: showCreateThreadModal() in src/js/features/thread.js
 * renders a "Thread name" text input and a "Type" select. Before the fix the
 * visible <label> elements carried no `for` attribute and the controls no
 * `aria-label`, so the controls had no programmatic accessible name. The
 * input's placeholder ("Discussion topic") was its only hint, and it vanishes
 * as soon as the user types.
 *
 * Assertions are scalar/boolean source checks only -- no happy-dom nodes are
 * constructed or deep-diffed (see scripts/run-node-test.mjs for why).
 * They must fail on the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/features/thread.js', import.meta.url),
    'utf8',
);

/** The innerHTML template built inside showCreateThreadModal(). */
function modalTemplate() {
    const m = SRC.match(/modal\.innerHTML = `([\s\S]*?)`;/);
    return m ? m[1] : '';
}

/** The single form-group whose visible <label> is `labelText`. */
function formGroupFor(labelText) {
    const html = modalTemplate();
    const re = new RegExp(
        '<div class="form-group">(?:(?!<div class="form-group">)[\\s\\S])*?'
        + '<label[^>]*>' + labelText + '</label>[\\s\\S]*?<\\/div>',
    );
    const m = html.match(re);
    return m ? m[0] : '';
}

/**
 * A control is named either by a label[for] pointing at its id (the preferred
 * fix: it also restores click-to-focus) or by its own aria-label.
 */
function isNamed(group, tag, id) {
    const labelled = new RegExp(`<label[^>]*\\bfor="${id}"`).test(group)
        && new RegExp(`<${tag}\\b[^>]*\\bid="${id}"`).test(group);
    const selfNamed = new RegExp(`<${tag}\\b[^>]*\\baria-label="[^"]+"`).test(group);
    return labelled || selfNamed;
}

test('the Thread name label is programmatically associated with its input', () => {
    const group = formGroupFor('Thread name');
    assert.ok(group, 'expected the Thread name form group in the create-thread modal');
    assert.ok(isNamed(group, 'input', 'thread-name-input'),
        'the visible label must name the input via for/id (or the input via aria-label)');
});

test('the Type label is programmatically associated with its select', () => {
    const group = formGroupFor('Type');
    assert.ok(group, 'expected the Type form group in the create-thread modal');
    assert.ok(isNamed(group, 'select', 'thread-type-select'),
        'the visible label must name the select via for/id (or the select via aria-label)');
});
