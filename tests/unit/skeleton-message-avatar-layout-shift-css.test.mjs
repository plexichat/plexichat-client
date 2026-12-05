/**
 * Skeleton message avatar geometry — scalar CSS/JS attribute assertions only.
 *
 * renderSkeletonMessages() emitted a bare `.skeleton-avatar` placeholder and
 * the `.skeleton-avatar` rule carried no width/height, so the avatar slot
 * collapsed to 0x0 while loading. When real messages replaced the skeleton,
 * the fixed 38px `.message-avatar` column appeared and every message body
 * jumped right (layout shift vs. the final content). The placeholder now
 * reserves the final 38px geometry in both the CSS primitive and the emitted
 * markup, mirroring the inline sizing already used for the member/user-panel
 * skeleton avatars. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const animationsCss = strip(read('../../src/css/utilities/animations.css'));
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

test('renderSkeletonMessages sizes its avatar placeholder (no bare collapsed slot)', () => {
    assert.equal(
        skeletonJs.includes('<div class="skeleton skeleton-avatar" style="width: 38px; height: 38px;"></div>'),
        true,
        'message skeleton avatar must carry the final 38px geometry',
    );
    assert.equal(
        skeletonJs.includes('<div class="skeleton skeleton-avatar"></div>'),
        false,
        'the old unsized avatar placeholder must be gone',
    );
});

test('.skeleton-avatar reserves a non-zero size that cannot shrink away', () => {
    const block = blockFor(animationsCss, '.skeleton-avatar');
    assert.match(block, /width:\s*38px\s*;/, 'placeholder width');
    assert.match(block, /height:\s*38px\s*;/, 'placeholder height');
    assert.match(block, /flex-shrink:\s*0\s*;/, 'placeholder keeps its slot in the flex row');
});

test('skeleton avatar geometry matches the final message avatar column', () => {
    const placeholder = blockFor(animationsCss, '.skeleton-avatar');
    const finalAvatar = blockFor(messagesCss, '.message-avatar, .message-gutter-compact');
    assert.equal(decl(finalAvatar, 'width'), '38px', 'final .message-avatar width');
    assert.equal(decl(finalAvatar, 'min-width'), '38px', 'final .message-avatar min-width');
    assert.equal(decl(finalAvatar, 'height'), '38px', 'final .message-avatar height');
    assert.equal(decl(placeholder, 'width'), decl(finalAvatar, 'width'), 'skeleton width == final width');
    assert.equal(decl(placeholder, 'height'), decl(finalAvatar, 'height'), 'skeleton height == final height');
});

test('inline-sized member/user-panel avatars keep their 32px size', () => {
    assert.equal(
        skeletonJs.split('style="width: 32px; height: 32px;"').length - 1,
        2,
        'member and user-panel skeleton avatars still size themselves inline (and win over the CSS rule)',
    );
});

test('avatar placeholder rule uses no hard-coded colours', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(blockFor(animationsCss, '.skeleton-avatar'), noHex, 'theme-aware sizing only');
});
