/**
 * Regression for the PlexiScribe open comment-marker state
 * (`.plexiscribe-comment-marker.open`, emitted by
 * src/js/plexiscribe/comment-nav.js).
 *
 * attachCommentAnchors() appends `.open` to in-document count badges when a
 * block still has unresolved threads. Only the neutral base and the
 * `.resolved` variant had CSS rules, so an open badge painted identically to
 * an unclassified one. The fix adds a dedicated rule using the file's
 * established accent-ink-on-tint pattern plus a bold weight.
 *
 * Scalar string / attribute assertions only - no happy-dom, no DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscribe/comment-nav.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact standalone selector rule. */
function ruleFor(selector) {
    const marker = selector + ' {';
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error('unbalanced block for ' + selector);
    }
    throw new Error(selector + ' not found in plexiscribe.css');
}

const OPEN = '.plexiscribe-editor mark.plexiscribe-comment-marker.open';
const RESOLVED = '.plexiscribe-editor mark.plexiscribe-comment-marker.resolved';

test('JS still emits the open state on comment count badges', () => {
    assert.match(js, /marker\.className\s*=\s*'plexiscribe-comment-marker'/);
    assert.match(js, /'\s*open'\s*:\s*'\s*resolved'/);
});

test('open comment marker has a dedicated rule with design tokens', () => {
    const body = ruleFor(OPEN);
    assert.match(body, /background:\s*rgb\(99 102 241 \/ 0\.32\)/);
    assert.match(body, /color:\s*var\(--accent-ink\)/);
    assert.match(body, /font-weight:\s*600/);
});

test('resolved marker rule is untouched and distinct from open', () => {
    const body = ruleFor(RESOLVED);
    assert.match(body, /background:\s*rgb\(100, 116, 139, 0\.25\)/);
    assert.doesNotMatch(body, /font-weight/);
    assert.notEqual(ruleFor(OPEN), body);
});
