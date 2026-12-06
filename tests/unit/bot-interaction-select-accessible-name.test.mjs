// A11y regression: message-component <select> menus were rendered with only a
// placeholder <option> and no programmatic name. renderSelectMenu now emits an
// explicit, attribute-escaped aria-label with a non-empty fallback.
// Scalar/attribute source assertions only; no DOM deep-diff (see
// scripts/run-node-test.mjs for why deep diffs are unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/bot-interaction.js', import.meta.url),
    'utf8',
);
const SELECT_LINE = SRC.split(/\r?\n/).find((line) =>
    line.includes("var html = '<select class=\"interaction-select\"")
);

test('bot interaction select markup exists', () => {
    assert.ok(SELECT_LINE, 'expected renderSelectMenu to emit an interaction-select <select>');
});

test('the interaction select has an explicit programmatic name', () => {
    assert.ok(SELECT_LINE);
    assert.match(SELECT_LINE, /aria-label="/,
        'aria-label names the select instead of relying only on the placeholder option');
});

test('the accessible name is attribute-escaped and non-empty', () => {
    assert.ok(SELECT_LINE);
    assert.match(SELECT_LINE, /escapeAttribute\(\s*sel\.placeholder\s*\|\|\s*'[^']+'\s*\)/,
        'bot-provided placeholder is attribute-escaped with a non-empty fallback');
    assert.doesNotMatch(SELECT_LINE, /aria-label="\s*"/, 'aria-label is never empty');
});

test('the placeholder option remains the initial visible choice', () => {
    assert.ok(SELECT_LINE);
    assert.match(SELECT_LINE, /<option value="">'\s*\+\s*ph\s*\+/, 'placeholder option is preserved');
});
