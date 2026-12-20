/**
 * Short-viewport guard for the message composer's growing pieces.
 *
 * #message-input-container is the last row of the main-content flex column:
 * the message list is the scrolling flex:1 pane above it, and the app shell
 * clips vertical overflow (`.app-page { overflow: auto hidden }`) without a
 * scrollport of its own. The auto-resized textarea (220px cap) and the
 * attachment preview tray (200px cap plus padding) both grow with their
 * content, so on a landscape phone - or the 320x180 CSS viewport of a
 * 640x360 window at 200% zoom - a single attachment plus a multi-line draft
 * already exceeds the space left under the header and pushes the send button
 * past the clipped bottom edge, where it cannot be clicked.
 *
 * The fix caps both pieces to a share of the visual viewport below 480px
 * tall. Both already scroll their own overflow, so nothing becomes
 * unreachable. These tests read the stylesheets directly: scalar string
 * assertions only, no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const MAIN = read('../../src/css/layout/main-content.css');
const INPUTS = read('../../src/css/components/inputs.css');
const MESSAGES = read('../../src/css/features/messages.css');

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

/** Declaration bodies of every `@media (<query>)` block, in source order. */
function mediaBlocks(css, query) {
    const plain = withoutComments(css);
    const marker = `@media (${query})`;
    const blocks = [];
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        if (at === -1) break;
        const open = plain.indexOf('{', at + marker.length);
        assert.notEqual(open, -1, `unbalanced media query: ${query}`);
        const close = blockEnd(plain, open);
        blocks.push(plain.slice(open + 1, close));
        from = close + 1;
    }
    return blocks;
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

/** The short-viewport block that carries a given rule. */
function shortBlockFor(selector) {
    const blocks = mediaBlocks(MAIN, 'height <= 480px');
    assert.ok(blocks.length > 0, 'missing @media (height <= 480px) in main-content.css');
    const block = blocks.find((candidate) => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).test(candidate);
    });
    assert.ok(block, `the short-viewport block must target ${selector}`);
    return block;
}

test('short viewports cap the composer textarea to the viewport', () => {
    const rule = blockFor(
        shortBlockFor('.message-input-container .composer-input'),
        '.message-input-container .composer-input',
    );
    assert.match(rule, /max-height:\s*min\(220px,\s*25vh\)\s*;/, 'needs a vh fallback cap');
    assert.match(rule, /max-height:\s*min\(220px,\s*25dvh\)\s*;/, 'dvh tracks mobile browser chrome');
    assert.ok(
        rule.indexOf('25vh') < rule.indexOf('25dvh'),
        'the vh fallback must be declared before the dvh cap',
    );
});

test('short viewports cap the attachment preview tray to the viewport', () => {
    const rule = blockFor(
        shortBlockFor('.message-input-container .attachment-preview-container'),
        '.message-input-container .attachment-preview-container',
    );
    assert.match(rule, /max-height:\s*min\(200px,\s*18vh\)\s*;/, 'needs a vh fallback cap');
    assert.match(rule, /max-height:\s*min\(200px,\s*18dvh\)\s*;/, 'dvh tracks mobile browser chrome');
    assert.ok(
        rule.indexOf('18vh') < rule.indexOf('18dvh'),
        'the vh fallback must be declared before the dvh cap',
    );
});

test('the caps are scoped to short viewports, not the base cascade', () => {
    // Drop every @media block, then look for bare rules on the two pieces.
    let plain = withoutComments(MAIN);
    for (;;) {
        const at = plain.indexOf('@media');
        if (at === -1) break;
        const open = plain.indexOf('{', at);
        const close = blockEnd(plain, open);
        plain = plain.slice(0, at) + plain.slice(close + 1);
    }
    assert.doesNotMatch(plain, /\.composer-input\s*\{/,
        'main-content.css must not restyle .composer-input outside the media query');
    assert.doesNotMatch(plain, /\.attachment-preview-container\s*\{/,
        'main-content.css must not restyle .attachment-preview-container outside the media query');
});

test('taller screens keep the reviewed component caps', () => {
    const textarea = blockFor(INPUTS, '.composer-input');
    assert.match(textarea, /max-height:\s*220px\s*;/, 'the desktop textarea cap is unchanged');
    assert.match(textarea, /overflow:\s*hidden\s+auto\s*;/, 'capped lines still scroll into view');

    const tray = blockFor(MESSAGES, '.attachment-preview-container');
    assert.match(tray, /max-height:\s*200px\s*;/, 'the desktop preview tray cap is unchanged');
    assert.match(tray, /overflow-y:\s*auto\s*;/, 'capped attachments still scroll into view');
});

test('the scoped selectors outrank the component rules regardless of import order', () => {
    // .message-input-container .composer-input is (0,2,0) against the
    // component rules' (0,1,0); main-content.css is imported before both
    // inputs.css and messages.css in entry-main.css, so only specificity can
    // make the caps win.
    const block = shortBlockFor('.message-input-container .composer-input');
    assert.match(block, /(?:^|\n)\s*\.message-input-container \.composer-input\s*\{/);
    assert.match(block, /(?:^|\n)\s*\.message-input-container \.attachment-preview-container\s*\{/);
});
