/**
 * WCAG 1.4.10 reflow guard for the PlexiScribe revision-history row actor.
 *
 * `.plexiscribe-history-row` is a `display:flex` space-between row: the
 * `.plexiscribe-history-meta` column (which carries `min-width: 0`) beside the
 * `.plexiscribe-history-actions` Preview / Restore buttons. history-ui.js
 * writes `'by user ' + version.actor + ' · ' + summary` into the
 * `.plexiscribe-history-actor` block child of that column. `version.actor` is
 * server-controlled and may be one unbreakable token; that block had no
 * line/clip rule, so a long actor overflowed the shrunken column and painted
 * over the sibling buttons at the 320px CSS width produced by 400% zoom (the
 * fixed-width history panel is `overflow: hidden`, so the tail was clipped).
 * Give the actor the same single-line ellipsis its label sibling uses.
 *
 * Read the stylesheet and renderer source directly — scalar/attribute
 * assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fileURLToPath(new URL('../../src/css/features/plexiscribe.css', import.meta.url));
const JS = fileURLToPath(new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url));
const css = fs.readFileSync(CSS, 'utf8');
const js = fs.readFileSync(JS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = selector + ' {';
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, 'unbalanced CSS block for: ' + selector);
    return plain.slice(open + 1, close);
}

test('history row stays a space-between flex row with sibling actions', () => {
    const row = blockFor('.plexiscribe-history-row');
    assert.match(row, /display:\s*flex\b/, 'meta and actions stay one flex row');
    assert.match(row, /justify-content:\s*space-between\b/, 'actions remain pinned to the row end');
    assert.match(blockFor('.plexiscribe-history-meta'), /min-width:\s*0\b/, 'meta column is shrinkable');
    assert.match(blockFor('.plexiscribe-history-actions'), /display:\s*flex\b/, 'Preview/Restore controls remain siblings');
});

test('actor line stays on one line and clips with an ellipsis', () => {
    const actor = blockFor('.plexiscribe-history-actor');
    assert.match(actor, /white-space:\s*nowrap\b/, 'actor stays on one line');
    assert.match(actor, /overflow:\s*hidden\b/, 'actor clips to its box instead of painting over the buttons');
    assert.match(actor, /text-overflow:\s*ellipsis\b/, 'a clipped actor ends in an ellipsis');
});

test('actor can shrink below its min-content width', () => {
    const actor = blockFor('.plexiscribe-history-actor');
    assert.match(
        actor,
        /min-width:\s*0\b/,
        'the block child must shrink below an unbreakable actor token so actions stay inside the panel',
    );
});

test('fix is geometry-only: existing type and ink are untouched', () => {
    const actor = blockFor('.plexiscribe-history-actor');
    assert.match(actor, /font-size:\s*var\(--text-2xs\)/, 'font-size token unchanged');
    assert.match(actor, /color:\s*var\(--text-muted,/, 'muted ink token unchanged');
    assert.doesNotMatch(actor, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    assert.doesNotMatch(actor, /\bpadding\s*:|\bmargin\s*:/, 'no spacing property introduced');
});

test('live markup mounts the server-controlled actor beside the row actions', () => {
    assert.match(js, /actor\.className = 'plexiscribe-history-actor'/, 'actor node is mounted in live JS');
    assert.match(js, /actor\.textContent = 'by user ' \+ version\.actor/, 'server actor value is the row content');
    assert.match(js, /meta\.append\(label, actor\)/, 'actor lives inside the shrinkable meta column');
    assert.match(js, /row\.appendChild\(meta\)/, 'meta column is in the flex row');
    assert.match(js, /actions\.className = 'plexiscribe-history-actions'/, 'actions sibling exists');
    assert.match(js, /previewBtn\.textContent = 'Preview'/, 'Preview control is a sibling in the same row');
    assert.match(js, /row\.appendChild\(actions\)/, 'actions mounted in the same row');
});
