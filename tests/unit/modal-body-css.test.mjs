/**
 * Modal body region — scalar CSS-text assertions only.
 *
 * src/js/ui/modal.js (and every feature dialog) emits `<div class="modal-body">`
 * containers, yet no committed stylesheet declared that class: body copy had
 * no themed ink or rhythm of its own. modals.css now gives it a minimal
 * token-backed rule. No DOM construction / happy-dom deep diff — plain string
 * and attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals.css');
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/ui/modal.js');

/** Declaration body of an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('app JS emits modal-body containers (non-vacuity)', () => {
    assert.match(js, /export function showForceUsernameChangeModal/, 'emitter must exist');
    assert.match(js, /export function showAccountSuspendedModal/, 'suspended dialog must exist');
    const hits = js.match(/class="modal-body"/g) || [];
    assert.ok(hits.length >= 3, 'modal.js must emit several modal-body containers');
});

test('modal-body has a rule of its own in modals.css', () => {
    const block = blockFor('.modal-body');
    assert.match(block, /color:\s*var\(--text-secondary\)\s*;/,
        'body copy must use the themed secondary ink token');
    assert.match(block, /padding-block:\s*var\(--space-sm\)\s*;/,
        'body rhythm must use the spacing scale token');
});

test('the rule uses declared design tokens only', () => {
    const block = blockFor('.modal-body');
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\bhsl a?\(|\boklch\(/,
        'no hard-coded colours');
    assert.match(variables, /--text-secondary:/, 'ink token must exist in the design system');
    assert.match(variables, /--space-sm:/, 'spacing token must exist in the design system');
});

test('existing modal frame and tone rules are untouched', () => {
    assert.match(blockFor('.modal-content'), /padding:\s*var\(--space-lg\)\s*;/);
    assert.match(blockFor('.modal-warning'), /border:\s*2px solid var\(--warning\)\s*;/);
    assert.match(blockFor('.modal-danger'), /border:\s*2px solid var\(--danger\)\s*;/);
    assert.match(blockFor('.modal-backdrop'), /z-index:\s*var\(--z-modal-backdrop\)\s*;/);
});
