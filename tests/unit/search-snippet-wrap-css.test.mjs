/**
 * Snippet readability guard for message-search results.
 *
 * `.search-content` renders each result's escaped snippet (up to 240 chars of
 * message content, including the restored <mark class="search-highlight"> hit
 * and any long unbroken token such as a URL). It used to be a single clipped
 * line: `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`.
 * That silently hid the matched term whenever the hit fell past the visible
 * width, and clipped any long URL/code token. The fix lets the snippet wrap and
 * break long tokens anywhere so the whole context (and the highlight) shows:
 *   overflow-wrap: anywhere;
 *
 * This is the same wrapping strategy already used by the analogous
 * `.pinned-content` block in this stylesheet (minus the now-removed clipping).
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const VOICE_CSS = fileURLToPath(new URL('../../src/css/features/voice.css', import.meta.url));
const css = fs.readFileSync(VOICE_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('search snippet text breaks long tokens so they are not clipped', () => {
    const block = blockFor('.search-content');
    assert.match(
        block,
        /overflow-wrap:\s*anywhere\b/,
        'snippet text must wrap long unbroken tokens/URLs (and the highlight) into view',
    );
});

test('no snippet rule forces a single clipped line that hides the highlight', () => {
    const block = blockFor('.search-content');
    assert.doesNotMatch(block, /white-space:\s*nowrap\b/,
        'nowrap prevents overflow-wrap from taking effect');
    assert.doesNotMatch(block, /text-overflow:\s*ellipsis\b/,
        'ellipsis clipping hides matched terms past the visible width');
});

test('search highlight rule is preserved with theme-aware ink', () => {
    const block = blockFor('.search-highlight');
    assert.match(block, /color:\s*var\(--text-primary\)/,
        'highlight must keep the theme-aware foreground token');
});
