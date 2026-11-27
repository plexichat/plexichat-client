/**
 * UI-ZA237 scalar guard. mentions.js emits the self-mention state as
 * `<span class="mention mention-me" ...>`, but that state painted its ink with
 * a bare `color: white` over a 50% accent wash: in the light theme the wash
 * composites to a near-white mint and white ink measures ~1.4:1, far below
 * WCAG AA. The fix binds the ink to the theme-aware `--text-primary` token.
 * Scalar/string assertions only -- no DOM and no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const mentionsCss = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/mentions.css', import.meta.url)), 'utf8'
).replace(/\/\*[\s\S]*?\*\//g, '');
const mentionsJs = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/mentions.js', import.meta.url)), 'utf8'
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

test('message renderer still emits the self-mention state class', () => {
    assert.match(mentionsJs, /token\.isMe \? 'mention-me' : ''/);
});

test('self-mention ink is a theme token, not bare white', () => {
    const block = blockFor(mentionsCss, '.mention.mention-me');
    assert.match(block, /background:\s*rgb\(var\(--accent-rgb\),\s*0\.5\)\s*;/,
        'the 50% accent wash is preserved');
    assert.match(block, /color:\s*var\(--text-primary\)\s*;/,
        'self-mention ink uses the theme-aware text token');
    assert.doesNotMatch(block, /color:\s*(?:white|#fff\b|#ffffff\b)/i,
        'no bare light ink on the accent wash');
});

test('self-mention rule introduces no hard-coded colours', () => {
    const block = blockFor(mentionsCss, '.mention.mention-me');
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, 'rule must stay theme-aware');
});
