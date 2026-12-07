/**
 * Visual regression guard for inline form validation spacing.
 *
 * `.form-group .field-error` used `margin-top: 4px`, which pinned the error
 * message tighter to the input than the label sits above it (6px), leaving the
 * error cramped and the label/input/error rhythm asymmetric. It now uses the
 * same `--space-2xs` token value (6px) as the label's margin, so spacing above
 * and below the control matches.
 *
 * Static CSS contract assertions only (strings/scalars): no happy-dom DOM
 * deep-diff, which OOMs under this suite's memory cap.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const inputsCss = readFileSync(new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

function ruleBlock(css, selector) {
    const start = css.indexOf(selector);
    assert.notEqual(start, -1, `expected a ${selector} rule`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.ok(open !== -1 && close > open, `expected ${selector} to be a rule block`);
    return css.slice(open + 1, close);
}

test('inline field error uses the spacing token instead of a magic 4px', () => {
    const block = ruleBlock(inputsCss, '.form-group .field-error');
    assert.match(block, /margin-top:\s*var\(--space-2xs\)/);
    assert.doesNotMatch(block, /margin-top:\s*4px/);
});

test('label/input/error spacing is symmetric at the same token value', () => {
    const label = ruleBlock(inputsCss, '.form-group label');
    assert.match(label, /margin-bottom:\s*6px/);
    assert.match(variablesCss, /--space-2xs:\s*6px/);
});

test('the error rule keeps its legibility declarations', () => {
    const block = ruleBlock(inputsCss, '.form-group .field-error');
    assert.match(block, /display:\s*block/);
    assert.match(block, /font-size:\s*var\(--text-xs\)/);
    assert.match(block, /color:\s*var\(--error\)/);
});
