/**
 * State-machine idle placeholder — scalar CSS/JS-text assertions only.
 *
 * createStateView()'s idle renderer emits `.pcx-state-idle` as the DOM node
 * for the initial state, but state-machine-view.css had no rule for that
 * class: the "Nothing to show yet." placeholder inherited the stage's
 * `--text-secondary` ink with no dedicated treatment. A minimal rule now
 * gives it token-backed muted ink. Reads source as text; no happy-dom, no
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/state-machine-view.css');
const js = read('../../src/js/ui/state-machine-view.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('idle renderer still emits the dedicated idle state class', () => {
    assert.match(js, /el\.className = 'pcx-state-idle'/, 'idle renderer emits .pcx-state-idle');
    assert.match(js, /el\.textContent = 'Nothing to show yet\.'/, 'idle placeholder copy preserved');
    assert.match(js, /options\.initialState : 'idle'/, 'idle remains the default state');
});

test('the idle state class now has exactly one CSS rule of its own', () => {
    const rules = css.match(/^\.pcx-state-idle\s*\{/gm) || [];
    assert.equal(rules.length, 1, 'one dedicated .pcx-state-idle rule');
    assert.doesNotThrow(() => blockFor(css, '.pcx-state-idle'));
});

test('idle rule uses token-backed muted ink and no bare colour literals', () => {
    const rule = blockFor(css, '.pcx-state-idle');
    assert.match(rule, /color:\s*var\(--text-muted\)\s*;/, 'muted ink from the design system');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, 'no hard-coded colours');
});

test('referenced token exists and sibling state rules are untouched', () => {
    assert.match(variables, /--text-muted:/, '--text-muted must be defined');
    assert.match(css, /\.pcx-state-stage\s*\{[\s\S]*?color:\s*var\(--text-secondary\)\s*;/, 'stage baseline intact');
    assert.match(css, /\.pcx-state-view\[data-state='content'\] \.pcx-state-stage\s*\{/, 'content rule intact');
    assert.match(css, /\.pcx-state-view\[data-state='error'\] \.pcx-state-message\s*\{/, 'error rule intact');
});
