/**
 * Portrait-phone keyboard guard for the message composer's growing pieces.
 *
 * The short-viewport caps in layout/main-content.css are scoped to
 * `@media (height <= 480px)`. On a portrait phone (320x568 / 360x640) the
 * layout viewport does not shrink when the on-screen keyboard opens, so that
 * query never matches while typing - even though mobile.js measures the visual
 * viewport and shrinks .app-container to it. The auto-resized textarea (220px
 * cap) and the attachment tray (200px cap) could therefore grow past the space
 * left under the 64px header and push the send button behind the keyboard,
 * where it cannot be tapped.
 *
 * The fix caps both pieces to a share of the visual viewport
 * (`100dvh - --keyboard-height`, which mobile.js already publishes) while
 * `body.mobile-layout.keyboard-visible`. Both pieces scroll their own
 * overflow, so nothing becomes unreachable, and the reviewed caps are
 * untouched while the keyboard is closed. Scalar CSS-text assertions only -
 * no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const INPUTS = read('../../src/css/components/inputs.css');
const MESSAGES = read('../../src/css/features/messages.css');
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
    const plain = withoutComments(css);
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

/** Slice of `src` between two markers (the end marker is excluded). */
function between(src, startMarker, endMarker) {
    const a = src.indexOf(startMarker);
    assert.notEqual(a, -1, `missing start marker: ${startMarker}`);
    const b = src.indexOf(endMarker, a + startMarker.length);
    assert.notEqual(b, -1, `missing end marker: ${endMarker}`);
    return src.slice(a, b);
}

const INPUT_SELECTOR =
    'body.mobile-layout.keyboard-visible .message-input-container .composer-input';
const TRAY_SELECTOR =
    'body.mobile-layout.keyboard-visible .message-input-container .attachment-preview-container';

test('keyboard-open portrait composer caps the textarea to the visual viewport', () => {
    // The rule must be unconditional: a media query around it would miss the
    // portrait keyboard, where the layout viewport stays 568/640px tall.
    const rule = blockFor(withoutMediaBlocks(RESPONSIVE), INPUT_SELECTOR);
    assert.match(
        rule,
        /max-height:\s*min\(220px,\s*calc\(\(100vh - var\(--keyboard-height,\s*0px\)\) \* 0\.25\)\)\s*;/,
        'needs a vh fallback cap tied to the measured keyboard height',
    );
    assert.match(
        rule,
        /max-height:\s*min\(220px,\s*calc\(\(100dvh - var\(--keyboard-height,\s*0px\)\) \* 0\.25\)\)\s*;/,
        'dvh tracks mobile browser chrome',
    );
    assert.ok(
        rule.indexOf('100vh') < rule.indexOf('100dvh'),
        'the vh fallback must be declared before the dvh cap',
    );
});

test('keyboard-open portrait composer caps the attachment tray to the visual viewport', () => {
    const rule = blockFor(withoutMediaBlocks(RESPONSIVE), TRAY_SELECTOR);
    assert.match(
        rule,
        /max-height:\s*min\(200px,\s*calc\(\(100vh - var\(--keyboard-height,\s*0px\)\) \* 0\.18\)\)\s*;/,
        'needs a vh fallback cap tied to the measured keyboard height',
    );
    assert.match(
        rule,
        /max-height:\s*min\(200px,\s*calc\(\(100dvh - var\(--keyboard-height,\s*0px\)\) \* 0\.18\)\)\s*;/,
        'dvh tracks mobile browser chrome',
    );
    assert.ok(
        rule.indexOf('100vh') < rule.indexOf('100dvh'),
        'the vh fallback must be declared before the dvh cap',
    );
});

test('the responsive caps only apply while the keyboard is open', () => {
    for (const needle of ['.composer-input', '.attachment-preview-container']) {
        const rules = rulesFor(RESPONSIVE, needle);
        assert.ok(rules.length > 0, `responsive.css must mention ${needle}`);
        const caps = rules.filter((rule) => /max-height\s*:/.test(rule.body));
        assert.ok(caps.length > 0, `responsive.css must cap ${needle}`);
        for (const rule of caps) {
            assert.match(
                rule.selector,
                /body\.mobile-layout\.keyboard-visible/,
                `${needle} may only be capped under the keyboard-open scope, got: ${rule.selector}`,
            );
        }
    }
});

test('mobile.js publishes the keyboard height before flagging the keyboard state', () => {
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
    assert.ok(
        setHeight < addClass,
        'the height must exist before the class that makes the caps match',
    );

    const reset = between(
        MOBILE,
        '_resetKeyboardAdjustments() {',
        '// Scroll back to top',
    );
    assert.match(
        reset,
        /document\.documentElement\.style\.removeProperty\('--keyboard-height'\)/,
        'the custom property is cleared when the keyboard closes',
    );
    assert.match(
        reset,
        /document\.body\.classList\.remove\('keyboard-visible'\)/,
        'the keyboard-open state class is cleared when the keyboard closes',
    );
});

test('the capped surfaces are real and keep their reviewed resting caps', () => {
    assert.match(blockFor(INPUTS, '.composer-input'), /max-height:\s*220px\s*;/);
    assert.match(
        blockFor(MESSAGES, '.attachment-preview-container'),
        /max-height:\s*200px\s*;/,
    );
    assert.match(MOBILE, /vv\.addEventListener\('resize'/, 'mobile.js is where the height is measured');
});
