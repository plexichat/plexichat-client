/**
 * A11y regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the create-scheduled-message
 * inline form rendered visible <label>Message Content>, <label>Date> and
 * <label>Time> beside their controls without associating them (no for/id,
 * no wrapping). The controls already carried aria-label hints, but the
 * visible labels must name them via for/id as well.
 *
 * Scalar/source-attribute assertions only -- no happy-dom DOM deep-diff
 * (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/features/scheduled.js', import.meta.url),
    'utf8',
);

const PAIRS = [
    ['Message Content', 'sched-msg-content', 'textarea'],
    ['Date', 'sched-msg-date', 'input'],
    ['Time', 'sched-msg-time', 'input'],
];

for (const [text, id, tag] of PAIRS) {
    test(`the visible "${text}" label is associated with #${id}`, () => {
        const re = new RegExp(
            '<label\\b([^>]*)>\\s*' + text + '\\s*</label>[\\s\\S]{0,400}?<(?:input|select|textarea)\\b[^>]*\\bid="' + id + '"[^>]*>',
            'i',
        );
        const group = SRC.match(re);
        assert.ok(group,
            `expected the "${text}" label adjacent to its #${id} control in scheduled.js`);
        assert.match(group[1], new RegExp('\\bfor="' + id + '"'),
            `the visible "${text}" label must be associated with #${id} via for/id`);
        assert.match(group[0], new RegExp('<' + tag + '\\b'),
            `expected a <${tag}> control for #${id}`);
    });
}

test('each associated scheduled-form label resolves to exactly one control id', () => {
    for (const [text, id] of PAIRS) {
        const labels = (SRC.match(new RegExp('<label for="' + id + '"', 'g')) || []).length;
        const controls = (SRC.match(new RegExp('\\bid="' + id + '"', 'g')) || []).length;
        assert.equal(labels, 1, `${text}: exactly one associated label`);
        assert.equal(controls, 1, `${text}: exactly one control id`);
    }
});
