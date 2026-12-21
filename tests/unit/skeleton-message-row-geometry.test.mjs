/**
 * Message-list skeleton geometry — scalar CSS assertions only.
 *
 * renderSkeletonMessages() paints `.skeleton-message-row` placeholders into
 * the same `#messages-list` flex column that later holds real `.message`
 * rows. The placeholder carried 8px vertical padding while a real row uses
 * 6px and was a shrinkable flex item while `.message` is `flex-shrink: 0`,
 * so eight placeholders reserved 32px more than the rows they replaced and
 * the list jumped when the channel painted. Mirror the final row box. Read
 * the stylesheets directly: string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const mainCss = strip(read('../../src/css/layout/main-content.css'));
const messagesCss = strip(read('../../src/css/features/messages.css'));
const skeletonJs = read('../../src/js/ui/skeleton.js');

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

/** First `<prop>: <value>;` declaration in a CSS block, trimmed. */
function decl(block, prop) {
    const match = block.match(new RegExp(`${prop}:\\s*([^;]+);`));
    assert.ok(match, `missing declaration: ${prop}`);
    return match[1].trim();
}

test('the skeleton loader still emits the row class the geometry rule targets', () => {
    assert.match(skeletonJs, /skeleton-message-row/,
        'renderSkeletonMessages must emit .skeleton-message-row');
});

test('message skeleton row keeps the final message row padding', () => {
    const skeleton = blockFor(mainCss, '.skeleton-message-row');
    const message = blockFor(messagesCss, '.message');
    assert.equal(decl(skeleton, 'padding'), decl(message, 'padding'),
        'placeholder inset must match the rows being replaced');
});

test('message skeleton row keeps the final message row gap', () => {
    const skeleton = blockFor(mainCss, '.skeleton-message-row');
    const message = blockFor(messagesCss, '.message');
    assert.equal(decl(skeleton, 'gap'), decl(message, 'gap'),
        'avatar-to-body gap must match the final row');
});

test('message skeleton row does not shrink in the flex message list', () => {
    const skeleton = blockFor(mainCss, '.skeleton-message-row');
    const message = blockFor(messagesCss, '.message');
    assert.equal(decl(skeleton, 'flex-shrink'), decl(message, 'flex-shrink'),
        'placeholders must reserve their box exactly like real rows');
});

test('message skeleton row rule uses no hard-coded colours', () => {
    const skeleton = blockFor(mainCss, '.skeleton-message-row');
    assert.doesNotMatch(skeleton, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
        'theme-aware tokens only');
});
