/**
 * Message avatar stays square in the Next theme.
 *
 * The shared message column in features/messages.css pins the avatar to a
 * 38px square (width/min-width/max-width/height), matching the 38px grouped
 * continuation gutter and the 38px loading skeleton. themes/next.css then
 * re-declared `width: 36px; height: 36px` on `.message-avatar`. The width can
 * never apply - the base `min-width: 38px` still wins - but the height does,
 * so the squircle rendered 38x36 (and 32x36 in compact mode, where the 32px
 * override wins on width/min/max but loses on height to the later theme
 * rule): a non-square avatar that also shifts when the skeleton is replaced.
 *
 * Scalar CSS assertions only: stylesheets are read as text, the cascade is
 * applied by hand (specificity, then import order), no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const strip = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

const avatarsCss = strip(read('../../src/css/components/avatars.css'));
const messagesCss = strip(read('../../src/css/features/messages.css'));
const nextCss = strip(read('../../src/css/themes/next.css'));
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

/** Resolve the used width/height the way the box model does. */
function usedBox(merged) {
    const width = Math.min(
        Math.max(pixels(merged.width, 0), pixels(merged['min-width'], 0)),
        pixels(merged['max-width'], Infinity),
    );
    const height = Math.max(pixels(merged.height, 0), pixels(merged['min-height'], 0));
    return { width, height };
}

/**
 * Merge the layers that reach `.message-avatar` in cascade order:
 * avatars.css (0,1,0) < messages.css base (0,1,0) < compact mode (0,2,1,
 * messages.css) < Next theme (0,2,1, next.css imported later).
 */
function resolvedAvatar(compact) {
    return {
        ...declarations(blockFor(avatarsCss, '.message-avatar')),
        ...declarations(blockFor(messagesCss, '.message-avatar, .message-gutter-compact')),
        ...(compact
            ? declarations(blockFor(messagesCss, 'body.compact-mode .message-avatar,\nbody.compact-mode .message-gutter-compact'))
            : {}),
        ...declarations(blockFor(nextCss, 'body.theme-next .message-avatar')),
    };
}

test('next.css is imported after the message column it refines', () => {
    const messagesAt = entryMainCss.indexOf('./features/messages.css');
    const nextAt = entryMainCss.indexOf('./themes/next.css');
    assert.ok(messagesAt >= 0, 'messages.css import present');
    assert.ok(nextAt >= 0, 'next.css import present');
    assert.ok(nextAt > messagesAt, 'the theme layer must come after the feature layer');
});

test('the Next theme does not pin its own avatar size', () => {
    const next = declarations(blockFor(nextCss, 'body.theme-next .message-avatar'));
    assert.equal(next.width, undefined, 'width belongs to the shared 38px message column');
    assert.equal(next.height, undefined, 'height belongs to the shared 38px message column');
    assert.equal(next['border-radius'], 'var(--sq-sm)', 'the squircle surface treatment stays');
    assert.equal(next['corner-shape'], 'var(--corner-smoothing)', 'corner smoothing stays');
});

test('the message avatar resolves to a 38px square in the Next theme', () => {
    const box = usedBox(resolvedAvatar(false));
    assert.deepEqual(box, { width: 38, height: 38 }, 'avatar must stay square at the shared column size');
});

test('compact mode keeps a 32px square avatar in the Next theme', () => {
    const box = usedBox(resolvedAvatar(true));
    assert.deepEqual(box, { width: 32, height: 32 }, 'compact mode sizes all four properties together');
});

test('grouped continuation rows keep the same column as full rows', () => {
    for (const [compact, selector] of [
        [false, '.message-avatar, .message-gutter-compact'],
        [true, 'body.compact-mode .message-avatar,\nbody.compact-mode .message-gutter-compact'],
    ]) {
        const gutter = declarations(blockFor(messagesCss, selector));
        const avatar = usedBox(resolvedAvatar(compact));
        assert.equal(avatar.width, pixels(gutter.width, 0), `gutter width matches avatar width (compact: ${compact})`);
        assert.equal(avatar.width, pixels(gutter['min-width'], 0), `gutter min-width matches (compact: ${compact})`);
        assert.equal(avatar.width, pixels(gutter['max-width'], 0), `gutter max-width matches (compact: ${compact})`);
    }
});
