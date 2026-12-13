/**
 * Member-list boot skeleton geometry - scalar CSS assertions only.
 *
 * init() paints `renderSkeletonMembers()` into #members-list while the first
 * roster loads, then renderMembersList() replaces the rows with real
 * `.member-item` rows. The placeholder was 44px tall (32px avatar + 6px
 * vertical padding) with an 8px gap and no bottom margin, but a real member
 * row is 50px (32px avatar + 8px vertical padding + 2px margin) with a 10px
 * gap. Eight placeholders therefore reserved 48px less than the roster that
 * replaced them and the sidebar jumped on every server switch. The row now
 * mirrors the final member row box. Read the stylesheets directly:
 * string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const mainCss = strip(read('../../src/css/layout/main-content.css'));
const membersCss = strip(read('../../src/css/features/members.css'));
const skeletonJs = read('../../src/js/ui/skeleton.js');

/**
 * Declaration block of an exact `selector { ... }` rule, anchored to a rule
 * boundary so `.member-item` cannot match a composed selector's tail.
 */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', match.index);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

/** First `<prop>: <value>;` declaration in a CSS block, trimmed. */
function decl(block, prop) {
    const match = block.match(new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+);`));
    assert.ok(match, `missing declaration: ${prop}`);
    return match[1].trim();
}

/** First length in a shorthand such as `8px 10px`. */
function firstLength(value) {
    return Number.parseFloat(value.trim().split(/\s+/)[0]);
}

test('the member skeleton loader still emits the row class and its avatar size', () => {
    const start = skeletonJs.indexOf('export function renderSkeletonMembers');
    const end = skeletonJs.indexOf('export function renderSkeletonUserPanel');
    assert.notEqual(start, -1, 'renderSkeletonMembers must exist');
    assert.notEqual(end, -1, 'renderSkeletonUserPanel must follow it');
    const fn = skeletonJs.slice(start, end);
    assert.match(fn, /skeleton-member-row/, 'the loader emits the row the rule targets');
    assert.match(fn, /width: 32px; height: 32px;/, 'the placeholder avatar keeps its final size');
});

test('member skeleton row reserves the final member row box', () => {
    const skeleton = blockFor(mainCss, '.skeleton-member-row');
    const item = blockFor(membersCss, '.member-item');
    const avatar = blockFor(membersCss, '.member-item .member-avatar');

    assert.equal(decl(skeleton, 'padding'), decl(item, 'padding'),
        'placeholder padding must match the real member row');
    assert.equal(decl(skeleton, 'gap'), decl(item, 'gap'),
        'placeholder gap must match the real member row');
    assert.equal(decl(skeleton, 'margin-bottom'), decl(item, 'margin-bottom'),
        'placeholder bottom rhythm must match the real member row');

    const avatarHeight = Number.parseFloat(decl(avatar, 'height'));
    const skeletonHeight = firstLength(decl(skeleton, 'padding')) * 2 + avatarHeight;
    const itemHeight = firstLength(decl(item, 'padding')) * 2 + avatarHeight;
    assert.equal(skeletonHeight, itemHeight,
        'avatar plus vertical padding must reserve the same height as the real row');
});

test('member skeleton text line cannot grow past the avatar slot', () => {
    const text = blockFor(mainCss, '.skeleton-member-row .skeleton-text');
    const avatar = blockFor(membersCss, '.member-item .member-avatar');
    assert.ok(
        Number.parseFloat(decl(text, 'height')) <= Number.parseFloat(decl(avatar, 'height')),
        'the text placeholder must stay within the row height owned by the avatar',
    );
});

test('member skeleton rule uses no hard-coded colours', () => {
    const skeleton = blockFor(mainCss, '.skeleton-member-row');
    assert.doesNotMatch(skeleton, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
        'theme-aware tokens only');
});
