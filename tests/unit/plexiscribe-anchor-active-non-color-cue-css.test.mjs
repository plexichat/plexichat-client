/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiScribe active comment
 * anchor (`.plexiscribe-anchor-active`, toggled in
 * src/js/plexiscribe/comment-nav.js).
 *
 * setActiveAnchor() paints the block owning the focused comment thread with a
 * faint author background tint. Because every commented block already shares
 * the same `.plexiscribe-has-comments` left border, the active block had no
 * shape/text cue for greyscale or colour-blind readers.
 *
 * The fix keeps the original background token intact and adds an inset left
 * bar (box-shadow) on the active block only as a non-colour cue. Scalar string
 * assertions only - no DOM diffing / happy-dom.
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

/** Declaration body of the exact standalone selector rule. */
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

const ACTIVE = '.plexiscribe-editor [data-block-id].plexiscribe-anchor-active';
const IDLE = '.plexiscribe-editor [data-block-id].plexiscribe-has-comments';

test('active comment anchor carries an inset left bar as a non-colour cue', () => {
    assert.match(
        ruleFor(ACTIVE),
        /box-shadow:\s*inset 3px 0 0 var\(--accent/,
        'the active comment block must be marked by shape, not hue alone',
    );
});

test('original active tint and shared idle left border are untouched', () => {
    assert.match(ruleFor(ACTIVE), /background:\s*rgba?\(99, 102, 241, 0\.12\)/);
    assert.match(ruleFor(IDLE), /border-left:\s*3px solid/);
    assert.doesNotMatch(ruleFor(IDLE), /box-shadow/);
});

test('JS still toggles the active anchor when a comment row is focused', () => {
    assert.match(js, /classList\.add\(['"]plexiscribe-anchor-active['"]\)/);
    assert.match(js, /querySelectorAll\(['"]\.plexiscribe-anchor-active['"]\)/);
});
