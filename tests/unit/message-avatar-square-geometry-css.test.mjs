/**
 * Message avatar geometry: components/avatars.css declares `.message-avatar`
 * at 40px and features/messages.css re-sizes the message column to 38px
 * (matching the 38x38 skeleton placeholder in animations.css). The base rule
 * also pinned `min-width`/`min-height: 40px`; a later `height: 38px` cannot
 * shrink below `min-height`, so every message avatar rendered 38px wide by
 * 40px tall -- a non-square squircle that also jumped 2px when the 38x38
 * skeleton was replaced by real rows.
 *
 * Scalar CSS assertions only: rules are read as text and the cascade is
 * applied by hand. No happy-dom DOM, no parsed-object deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const strip = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

const avatarsCss = strip(read('../../src/css/components/avatars.css'));
const messagesCss = strip(read('../../src/css/features/messages.css'));
const entryMainCss = strip(read('../../src/css/entry-main.css'));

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

/** Last declaration wins, matching the cascade for equal specificity. */
function declarations(block) {
    const result = {};
    for (const match of block.matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)) {
        result[match[1]] = match[2].trim();
    }
    return result;
}

function pixels(value, fallback) {
    if (value === undefined) return fallback;
    const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value);
    assert.ok(match, `expected a px length, got ${value}`);
    return Number(match[1]);
}

test('messages.css is imported after avatars.css, so its size override wins', () => {
    const avatarsAt = entryMainCss.indexOf("./components/avatars.css");
    const messagesAt = entryMainCss.indexOf("./features/messages.css");
    assert.ok(avatarsAt >= 0, 'avatars.css import present');
    assert.ok(messagesAt >= 0, 'messages.css import present');
    assert.ok(messagesAt > avatarsAt, 'messages.css must come later in the cascade');
});

test('the message avatar column resolves to a 38px square', () => {
    const merged = {
        ...declarations(blockFor(avatarsCss, '.message-avatar')),
        ...declarations(blockFor(messagesCss, '.message-avatar, .message-gutter-compact')),
    };

    const width = Math.min(
        Math.max(pixels(merged.width, 0), pixels(merged['min-width'], 0)),
        pixels(merged['max-width'], Infinity),
    );
    const height = Math.max(pixels(merged.height, 0), pixels(merged['min-height'], 0));

    assert.equal(width, 38, 'message avatar width');
    assert.equal(height, 38, 'message avatar height');
    assert.equal(width, height, 'message avatar must stay square');
});

test('the base avatar rule keeps its flex-shrink guard', () => {
    const base = declarations(blockFor(avatarsCss, '.message-avatar'));
    assert.equal(base['flex-shrink'], '0', 'a fixed-size flex item must not shrink');
});
