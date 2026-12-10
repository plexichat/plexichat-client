/**
 * Context-menu loading state — scalar CSS/JS/attribute assertions only.
 *
 * showLoading()/show() in src/js/ui/context-menu.js emits an aria-disabled row
 * tagged `loading-item` with no click handler, but no stylesheet in the
 * committed tree declared that class: the row inherited the pointer cursor and
 * primary ink of an actionable item. context-menu.css now gives it a minimal
 * token-backed rule. No happy-dom DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/context-menu.css');
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/ui/context-menu.js');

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

test('app JS emits an aria-disabled loading-item row (non-vacuity)', () => {
    assert.match(js, /showLoading\(/, 'loading menu entry point must exist');
    assert.match(js, /row\.classList\.add\('loading-item'\)/, 'loading state class is emitted');
    assert.match(js, /row\.setAttribute\('aria-disabled',\s*'true'\)/, 'emitted row is disabled by attribute');
    assert.match(js, /\.context-menu-item:not\(\.loading-item\)/, 'loading rows are excluded from keyboard navigation');
});

test('loading-item has a rule of its own in context-menu.css', () => {
    const block = blockFor('.context-menu-item.loading-item');
    assert.match(block, /cursor:\s*default\s*;/, 'disabled row drops the pointer affordance');
    assert.match(block, /color:\s*var\(--text-muted\)\s*;/, 'ink uses the themed muted token');
});

test('the new rule uses declared design tokens only', () => {
    const block = blockFor('.context-menu-item.loading-item');
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\bhsl a?\(|\boklch\(|\brgba?\(/,
        'no hard-coded colours');
    assert.match(variables, /--text-muted:/, 'muted ink token must exist in the design system');
});

test('existing context-menu rules are untouched (danger ink uses the AA-safe danger tone)', () => {
    assert.match(blockFor('.context-menu-item:focus-visible'), /box-shadow:\s*var\(--focus-ring\)\s*;/);
    // --danger-hover, not --error: --error dropped below AA on this row's
    // own hover tint in nord (see context-menu-danger-ink-contrast-css).
    assert.match(blockFor('.context-menu-item.danger'), /color:\s*var\(--danger-hover\)\s*;/);
    assert.match(blockFor('.context-menu-separator'), /background:\s*var\(--border\)\s*;/);
    assert.match(blockFor('.context-menu'), /z-index:\s*var\(--z-context-menu\)\s*;/);
});
