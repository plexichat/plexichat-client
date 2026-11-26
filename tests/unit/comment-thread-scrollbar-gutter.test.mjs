/**
 * Comment-thread / reply scroll viewport gutter guard.
 *
 * `.plexiscribe-comments-list` is the fixed-height (panel `max-height: 60vh`)
 * scroll viewport holding the threaded comments and their replies. It is
 * `overflow-y: auto`, so the app's global 6px scrollbar (`utilities/effects.css`)
 * appears only once a thread overflows. Without a reserved gutter that bar pops
 * in and reflows every comment row and reply action by 6px on classic-scrollbar
 * platforms, and encroaches on the padded right edge on overlay platforms.
 *
 * `scrollbar-gutter: stable` reserves the gutter permanently. Scalar CSS-text
 * assertions only — no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (comments stripped). */
function ruleFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in plexiscribe.css`);
    const open = plain.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    return plain.slice(open + 1);
}

const commentsList = ruleFor(source, '.plexiscribe-comments-list');

test('comment thread list is the vertical scroll viewport', () => {
    assert.match(commentsList, /overflow-y:\s*auto\s*;/, 'thread/reply list must scroll');
});

test('comment thread list reserves a stable scrollbar gutter', () => {
    assert.match(
        commentsList,
        /scrollbar-gutter:\s*stable\s*;/,
        '.plexiscribe-comments-list must declare "scrollbar-gutter: stable" so ' +
        'the 6px scrollbar never reflows comment rows and reply actions when ' +
        'a thread overflows',
    );
});
