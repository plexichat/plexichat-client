/**
 * Portrait-phone keyboard guard for dialog panels.
 *
 * `.modal-content` and `.pcx-dialog-panel` are capped at `90vh` and centered
 * in the layout viewport, but the on-screen keyboard only shrinks the visual
 * viewport: mobile.js measures that overlap and publishes it as
 * `--keyboard-height` on <html> plus `body.keyboard-visible`, while the
 * layout viewport (and therefore `vh`) stays 568/640px tall. ui/modal.js
 * moves focus to the first control on open, so a dialog holding an input
 * raises the keyboard immediately - and its lower half (the focused field's
 * neighbours, the submit row) sat behind the keyboard, unreachable because
 * the scrollport itself extended under it.
 *
 * The fix top-aligns the dialog layer and caps the panel to the visible
 * height (`dvh - --keyboard-height` minus the safe-area/gutter the container
 * already reserves) while `body.mobile-layout.keyboard-visible`. Panels keep
 * their own scrollport, so every field and action stays reachable, and the
 * reviewed `90vh` caps are untouched with the keyboard closed.
 *
 * Scalar CSS-text and string assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const MODALS = read('../../src/css/components/modals.css');
const MOBILE = read('../../src/js/mobile.js');
const MODAL_JS = read('../../src/js/ui/modal.js');
const APP_HTML = read('../../src/app.html');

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

/** Selector and declaration body of every top-level rule (at-rules included as one rule). */
function allRules(css) {
    const plain = withoutComments(css);
    const rules = [];
    let i = 0;
    while (i < plain.length) {
        const open = plain.indexOf('{', i);
        if (open === -1) break;
        const close = blockEnd(plain, open);
        rules.push({
            selector: plain.slice(i, open).trim().replace(/\s+/g, ' '),
            body: plain.slice(open + 1, close),
        });
        i = close + 1;
    }
    return rules;
}

/** Top-level rules whose selector mentions `needle`. */
function rulesFor(css, needle) {
    return allRules(css).filter((rule) => rule.selector.includes(needle));
}

/** Slice of `src` between two markers (the end marker is excluded). */
function between(src, startMarker, endMarker) {
    const a = src.indexOf(startMarker);
    assert.notEqual(a, -1, `missing start marker: ${startMarker}`);
    const b = src.indexOf(endMarker, a + startMarker.length);
    assert.notEqual(b, -1, `missing end marker: ${endMarker}`);
    return src.slice(a, b);
}

const KEYBOARD_RULES = rulesFor(withoutMediaBlocks(RESPONSIVE), 'body.mobile-layout.keyboard-visible');

/** The single keyboard-scoped rule whose selector and body match. */
function keyboardRule(selectorNeedles, bodyPattern) {
    const matches = KEYBOARD_RULES.filter((rule) => (
        selectorNeedles.every((needle) => rule.selector.includes(needle))
        && bodyPattern.test(rule.body)
    ));
    assert.equal(matches.length, 1, `expected one keyboard-scoped rule for ${selectorNeedles.join(' + ')}`);
    return matches[0];
}

test('the dialog layer is centered in the layout viewport at rest', () => {
    const modal = blockFor(MODALS, '.modal');
    assert.match(modal, /position:\s*fixed\s*;/);
    assert.match(modal, /inset:\s*0\s*;/);
    assert.match(modal, /align-items:\s*center\s*;/);
    assert.match(blockFor(MODALS, '.modal-content'), /max-height:\s*90vh\s*;/);

    const dialog = blockFor(MODALS, '.pcx-dialog');
    assert.match(dialog, /position:\s*fixed\s*;/);
    assert.match(dialog, /align-items:\s*center\s*;/);
    assert.match(blockFor(MODALS, '.pcx-dialog-panel'), /max-height:\s*90vh\s*;/);
});

test('a real dialog with a text input exists and is focused on open', () => {
    // Non-vacuity for "the keyboard is actually open over a dialog": the
    // Create Server modal holds a text input and a textarea, and modal.js
    // focuses the first focusable control when a modal opens.
    const createServer = between(APP_HTML, 'id="create-server-modal"', 'id="join-server-modal"');
    assert.match(createServer, /class="modal-content"/);
    assert.match(createServer, /<input[\s\S]*?id="server-name"/);
    assert.match(createServer, /<textarea/);
    assert.match(MODAL_JS, /focusables\[0\]\.focus\(\)/);
});

test('keyboard-open dialogs top-align instead of centering under the keyboard', () => {
    const rule = keyboardRule(['.modal', '.pcx-dialog'], /align-items\s*:/);
    assert.match(rule.body, /align-items:\s*flex-start\s*;/);
});

test('keyboard-open classic modals cap the panel above the keyboard', () => {
    const rule = keyboardRule(['.modal-content', ':not(.modal-fullscreen)'], /max-height\s*:/);
    assert.match(rule.body, /max-height:\s*min\(90vh,/);
    assert.match(rule.body, /max-height:\s*min\(90dvh,/);
    assert.ok(rule.body.includes('100vh - var(--keyboard-height, 0px)'), 'vh fallback tied to the measured keyboard height');
    assert.ok(rule.body.includes('100dvh - var(--keyboard-height, 0px)'), 'dvh tracks mobile browser chrome');
    assert.ok(rule.body.includes('var(--safe-area-top)'), 'reserves the top safe area the container pads');
    assert.ok(rule.body.includes('var(--safe-area-bottom)'), 'reserves the bottom safe area');
    assert.ok(rule.body.includes('var(--space-md)'), 'keeps a gutter above the keyboard');
    assert.ok(
        rule.body.indexOf('100vh') < rule.body.indexOf('100dvh'),
        'the vh fallback must be declared before the dvh cap',
    );
});

test('keyboard-open dialog-service panels cap the panel above the keyboard', () => {
    const rule = keyboardRule(['.pcx-dialog-panel'], /max-height\s*:/);
    assert.match(rule.body, /max-height:\s*min\(90vh,/);
    assert.match(rule.body, /max-height:\s*min\(90dvh,/);
    assert.ok(rule.body.includes('100vh - var(--keyboard-height, 0px)'));
    assert.ok(rule.body.includes('100dvh - var(--keyboard-height, 0px)'));
    assert.ok(rule.body.includes('var(--safe-area-top)'));
    assert.ok(rule.body.includes('var(--safe-area-bottom)'));
    assert.ok(rule.body.includes('2 * var(--space-md)'), 'accounts for both dialog paddings');
    assert.ok(rule.body.indexOf('100vh') < rule.body.indexOf('100dvh'));
});

test('the caps only apply while the keyboard is open', () => {
    for (const needle of ['.modal-content', '.pcx-dialog-panel']) {
        const caps = rulesFor(RESPONSIVE, needle).filter((rule) => /max-height\s*:/.test(rule.body));
        assert.ok(caps.length > 0, `responsive.css must cap ${needle}`);
        for (const rule of caps) {
            assert.match(
                rule.selector,
                /body\.mobile-layout\.keyboard-visible/,
                `${needle} may only be capped under the keyboard-open scope, got: ${rule.selector}`,
            );
        }
    }
    // The unconditional fallback caps live in modals.css and stay reviewed.
    assert.equal(withoutMediaBlocks(RESPONSIVE).includes('.modal-content {'), false);
});

test('mobile.js publishes the keyboard height and clears it on close', () => {
    const apply = between(
        MOBILE,
        '_applyKeyboardAdjustments(keyboardHeight) {',
        '_resetKeyboardAdjustments()',
    );
    const setHeight = apply.indexOf(
        "document.documentElement.style.setProperty('--keyboard-height', keyboardHeight + 'px');",
    );
    const addClass = apply.indexOf("document.body.classList.add('keyboard-visible');");
    assert.notEqual(setHeight, -1, 'the keyboard height must be published as a custom property');
    assert.notEqual(addClass, -1, 'the keyboard-open state class must be added');
    assert.ok(setHeight < addClass, 'the height must exist before the class that makes the caps match');

    const reset = between(
        MOBILE,
        '_resetKeyboardAdjustments() {',
        '// Scroll back to top',
    );
    assert.match(reset, /document\.documentElement\.style\.removeProperty\('--keyboard-height'\)/);
    assert.match(reset, /document\.body\.classList\.remove\('keyboard-visible'\)/);
});
