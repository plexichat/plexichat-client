/**
 * Portrait-phone keyboard guard for the thread panels.
 *
 * `.threads-pane` / `.thread-drawer` (features/channels.css) are
 * `position: fixed` overlays appended to `.app-container`, and the drawer's
 * reply form (`#thread-input`) is its last row. On mobile the bottom nav is
 * reserved below them, and while the keyboard is open that reservation is
 * dropped - but the panels were still pinned to the layout viewport's bottom
 * edge. The on-screen keyboard shrinks only the visual viewport: mobile.js
 * measures the overlap, publishes `--keyboard-height` on <html> and flags
 * `body.keyboard-visible`, so without a lift the reply input sat behind the
 * keyboard.
 *
 * The fix lifts the panels' bottom edge by the measured overlap while
 * `body.mobile-layout.keyboard-visible`; the message list keeps its own
 * scrollport, so no row is lost, and the resting geometry is untouched with
 * the keyboard closed.
 *
 * Scalar CSS-text and string assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CHANNELS = read('../../src/css/features/channels.css');
const VARIABLES = read('../../src/css/base/variables.css');
const MOBILE = read('../../src/js/mobile.js');
const THREAD = read('../../src/js/features/thread.js');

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

/** Selector and declaration body of every top-level rule (at-rules counted as one). */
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

/** Top-level rules whose selector mentions every needle. */
function rulesFor(css, ...needles) {
    return allRules(css).filter((rule) => needles.every((needle) => rule.selector.includes(needle)));
}

/** Slice of `src` between two markers (the end marker is excluded). */
function between(src, startMarker, endMarker) {
    const a = src.indexOf(startMarker);
    assert.notEqual(a, -1, `missing start marker: ${startMarker}`);
    const b = src.indexOf(endMarker, a + startMarker.length);
    assert.notEqual(b, -1, `missing end marker: ${endMarker}`);
    return src.slice(a, b);
}

const basePanels = blockFor(CHANNELS, '.threads-pane, .thread-drawer');
const panelRules = rulesFor(CHANNELS, '.thread-drawer');
const keyboardRules = panelRules.filter((rule) => /keyboard-height/.test(rule.body));

test('the thread panels are fixed full-height overlays with a bottom input row', () => {
    assert.match(basePanels, /position:\s*fixed\s*;/);
    assert.match(basePanels, /top:\s*0\s*;/);
    assert.match(basePanels, /bottom:\s*0\s*;/);
    assert.match(basePanels, /flex-direction:\s*column\s*;/);
    assert.match(basePanels, /overflow:\s*hidden\s*;/);

    // The reply form is the last row (flex: 0 0 auto after the scrolling
    // message list), so it is exactly what the keyboard covers first.
    const form = blockFor(CHANNELS, '.thread-form');
    assert.match(form, /flex:\s*0\s+0\s+auto\s*;/);
    const messages = blockFor(CHANNELS, '.threads-list, .thread-messages');
    assert.match(messages, /flex:\s*1\s+1\s+auto\s*;/);
    assert.match(messages, /overflow-y:\s*auto\s*;/);
});

test('the reply composer can raise the keyboard over the drawer', () => {
    // Non-vacuity: the drawer carries an editable input and is mounted on
    // .app-container, so focusing it opens the keyboard in the same document.
    assert.match(THREAD, /<input id="thread-input"[^>]*class="form-input"/);
    assert.match(THREAD, /document\.querySelector\('\.app-container'\)\?\.appendChild\(drawer\)/);
});

test('the resting geometry pins the panels to the layout viewport bottom', () => {
    // Pre-existing geometry: bottom: 0 (the layout viewport), with no
    // keyboard-aware offset outside the keyboard-scoped rule below.
    assert.match(basePanels, /bottom:\s*0\s*;/);
    assert.doesNotMatch(basePanels, /keyboard-height/);
    for (const rule of panelRules) {
        if (/keyboard-height/.test(rule.body)) continue;
        assert.doesNotMatch(rule.body, /bottom:\s*var\(--keyboard-height/, rule.selector);
    }
});

test('keyboard-open panels lift above the keyboard', () => {
    assert.equal(keyboardRules.length, 1, 'expected one keyboard-scoped panel lift');
    const rule = keyboardRules[0];

    assert.match(rule.selector, /body\.mobile-layout\.keyboard-visible/);
    assert.match(rule.selector, /\.threads-pane/);
    assert.match(rule.selector, /\.thread-drawer/);
    assert.match(rule.body, /bottom:\s*var\(--keyboard-height,\s*0\)\s*;/, 'lift by the measured overlap');
    assert.match(rule.body, /padding-bottom:\s*0\s*;/, 'the hidden nav reservation stays dropped');
});

test('the lift only applies while the keyboard is open', () => {
    assert.ok(panelRules.length >= 2, 'channels.css must style the panels at rest and with the keyboard');
    for (const rule of keyboardRules) {
        assert.match(
            rule.selector,
            /body\.mobile-layout\.keyboard-visible/,
            `the keyboard lift must be scoped to the keyboard state, got: ${rule.selector}`,
        );
    }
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
    assert.ok(setHeight < addClass, 'the height must exist before the class that makes the rule match');

    const reset = between(
        MOBILE,
        '_resetKeyboardAdjustments() {',
        '// Scroll back to top',
    );
    assert.match(reset, /document\.documentElement\.style\.removeProperty\('--keyboard-height'\)/);
    assert.match(reset, /document\.body\.classList\.remove\('keyboard-visible'\)/);
});

test('the lift uses tokens, not hard-coded geometry or colours', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const rule of keyboardRules) {
        assert.doesNotMatch(rule.body, noHex, rule.selector);
        assert.doesNotMatch(rule.body, /\b\d+px\b(?!\))/, `${rule.selector} must not hard-code a height`);
    }
    for (const token of ['--keyboard-height', '--mobile-nav-height', '--safe-area-bottom']) {
        assert.match(VARIABLES + MOBILE + CHANNELS, new RegExp(`${token}`), `${token} must be referenced`);
    }
});
