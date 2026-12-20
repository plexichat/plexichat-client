/**
 * Portrait-phone keyboard guard for the toast stack.
 *
 * `.toast-container` is pinned to the layout viewport's bottom-right corner
 * (`position: fixed; bottom: 20px; right: 20px`). The on-screen keyboard only
 * shrinks the visual viewport: mobile.js measures that overlap and publishes
 * it as `--keyboard-height` on <html> plus `body.keyboard-visible`, while the
 * layout viewport (and therefore the fixed container's anchor) stays full
 * height. A toast raised while a field is focused - a failed send, a
 * validation error, an upload result - therefore slid in behind the keyboard,
 * invisible and unreadable even though it is a live region.
 *
 * The fix lifts the stack by the measured keyboard height while
 * `body.mobile-layout.keyboard-visible`, keeping the same 20px gutter above
 * the keyboard that the resting rule keeps above the viewport edge. With the
 * keyboard closed the reviewed resting rule is untouched.
 *
 * Scalar CSS-text and string assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const TOAST = read('../../src/css/components/toast.css');
const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const ENTRY = read('../../src/css/entry-main.css');
const TOAST_JS = read('../../src/js/ui/toast.js');
const MOBILE = read('../../src/js/mobile.js');

const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    assert.fail('unbalanced CSS block');
}

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(css, selector) {
    const plain = withoutComments(css);
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    return plain.slice(open + 1, blockEnd(plain, open));
}

/** Drop every @media block so only unconditional rules remain. */
function withoutMediaBlocks(css) {
    let plain = withoutComments(css);
    for (;;) {
        const at = plain.indexOf('@media');
        if (at === -1) break;
        const open = plain.indexOf('{', at);
        const close = blockEnd(plain, open);
        plain = plain.slice(0, at) + plain.slice(close + 1);
    }
    return plain;
}

/** Selector and declaration body of every rule whose selector mentions `needle`. */
function rulesFor(css, needle) {
    const plain = withoutMediaBlocks(css);
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${escaped}\\s*\\{`, 'g');
    const rules = [];
    let match;
    while ((match = re.exec(plain)) !== null) {
        const start = plain.lastIndexOf('}', match.index) + 1;
        const open = plain.indexOf('{', match.index);
        rules.push({
            selector: plain.slice(start, match.index).trim().replace(/\s+/g, ' '),
            body: plain.slice(open + 1, blockEnd(plain, open)),
        });
    }
    return rules;
}

test('the toast stack rests at the bottom-right corner of the viewport', () => {
    const block = blockFor(TOAST, '.toast-container');
    assert.match(block, /position:\s*fixed\s*;/);
    assert.match(block, /bottom:\s*20px\s*;/);
    assert.match(block, /right:\s*20px\s*;/);
});

test('the toast container is a body child, so a body keyboard flag reaches it', () => {
    // Non-vacuity for the `body.mobile-layout.keyboard-visible` scope: the
    // shared container is appended to document.body, not into the shrunk
    // .app-container, so it stays anchored to the unshrunk layout viewport.
    assert.match(TOAST_JS, /document\.body\.appendChild\(container\)/);
});

test('mobile.js publishes the keyboard height and flags the keyboard state', () => {
    assert.match(
        MOBILE,
        /document\.documentElement\.style\.setProperty\('--keyboard-height', keyboardHeight \+ 'px'\)/,
    );
    assert.match(MOBILE, /document\.body\.classList\.add\('keyboard-visible'\)/);
    assert.match(MOBILE, /document\.body\.classList\.remove\('keyboard-visible'\)/);
});

test('the keyboard-open toast stack is lifted above the on-screen keyboard', () => {
    const rules = rulesFor(RESPONSIVE, '.toast-container');
    assert.equal(rules.length, 1, 'expected exactly one responsive .toast-container rule');
    const [rule] = rules;
    assert.match(rule.selector, /body\.mobile-layout\.keyboard-visible/);
    assert.match(
        rule.body,
        /bottom:\s*calc\(var\(--keyboard-height,\s*0px\)\s*\+\s*var\(--space-5\)\)\s*;/,
        'expected the stack to keep its 20px gutter above the measured keyboard',
    );
});

test('the lift only applies while the keyboard is open', () => {
    // The resting rule is unconditional; the lift is scoped to both the
    // mobile layout and the keyboard flag, so a closed keyboard is untouched.
    const rules = rulesFor(RESPONSIVE, '.toast-container');
    for (const rule of rules) {
        assert.match(rule.selector, /keyboard-visible/, 'an unscoped override would move the stack at rest');
        assert.match(rule.selector, /mobile-layout/);
    }
});

test('responsive.css loads after toast.css so the lift wins the cascade', () => {
    const toastImport = ENTRY.indexOf("@import './components/toast.css';");
    const responsiveImport = ENTRY.indexOf("@import './utilities/responsive.css';");
    assert.notEqual(toastImport, -1, 'toast.css is not imported by the entry');
    assert.notEqual(responsiveImport, -1, 'responsive.css is not imported by the entry');
    assert.ok(responsiveImport > toastImport);
});

test('the fallback keeps the rule harmless without a measured height', () => {
    const [rule] = rulesFor(RESPONSIVE, '.toast-container');
    assert.match(rule.body, /var\(--keyboard-height,\s*0px\)/);
    assert.doesNotMatch(rule.body, /!important/, 'the lift should win by specificity, not !important');
});
