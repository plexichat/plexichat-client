/**
 * `.mention-avatar` must carry a background fill behind the avatar image.
 *
 * mentions.js renders the suggestion avatar as a bare div: for a user with
 * an avatar the inline style sets only `background-image` (plus size), while
 * the no-avatar branch sets an inline per-user `background` colour. The
 * `.mention-avatar` rule itself declared `background-size`/`position` but no
 * fill, so a transparent PNG avatar showed the dark `--bg-secondary`
 * dropdown surface through its clear areas and could vanish on it. Every
 * other avatar fallback (.user-avatar / .message-avatar / .friend-avatar)
 * is backed by `var(--accent)`; assert the same token here, with the
 * existing geometry/cover declarations untouched.
 *
 * Scalar CSS/JS contract checks only: read the sources as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function loadCss(name) {
    const url = fileURLToPath(new URL(`../../src/css/${name}`, import.meta.url));
    return fs.readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const mentionsCss = loadCss('components/mentions.css');
const mentionsJs = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/mentions.js', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector in a stylesheet. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('mention avatar markup relies on a background-image with no inline fill', () => {
    // The reason the stylesheet fill is needed: the image branch paints only
    // `background-image`, so the class rule is what sits behind transparency.
    assert.match(mentionsJs, /class="mention-avatar"/);
    assert.match(mentionsJs, /background-image:\s*url\(/);
});

test('mention avatar is backed by the shared accent avatar matte', () => {
    const block = blockFor(mentionsCss, '.mention-avatar');
    assert.match(
        block,
        /background-color:\s*var\(--accent\)\s*;/,
        '.mention-avatar must declare `background-color: var(--accent)` behind the avatar image',
    );
});

test('mention avatar geometry and cover fit are unchanged', () => {
    const block = blockFor(mentionsCss, '.mention-avatar');
    assert.match(block, /width:\s*28px\s*;/);
    assert.match(block, /height:\s*28px\s*;/);
    assert.match(block, /border-radius:\s*50%\s*;/);
    assert.match(block, /background-size:\s*cover\s*;/);
    assert.match(block, /background-position:\s*center\s*;/);
});

test('mention avatar fill is a theme token, not a hard-coded colour', () => {
    const block = blockFor(mentionsCss, '.mention-avatar');
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, '.mention-avatar must stay theme-aware');
});
