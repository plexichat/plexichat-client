/**
 * Width-cap guard for the PlexiSum merge-prompt action group.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the applications cap (d64708f4, `.application-actions` in
 * features/messages.css): `.plexisuite-merge-prompt-actions` in
 * suite/launcher.css carried the same shape. The banner
 * (`.plexisuite-merge-prompt`) already wraps, so at narrow widths the
 * group drops to its own line -- but the group itself had
 * `flex-shrink: 0` with no internal wrap and no width cap, so it was
 * sized to its max-content (Merge edits to server + Review locally +
 * Discard on one line, all nowrap `.btn` labels). At banner widths
 * narrower than that triple the buttons painted past the banner
 * instead of stacking inside it, exactly like the dropped
 * `.application-actions` line before its cap. Cap the group at the
 * banner width (invisible at wider widths, where max-content is below
 * the cap), let it wrap internally, and `justify-content: flex-end`
 * (a no-op at max-content) keeps each internally wrapped button at the
 * right edge the group occupies at wider widths.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/launcher.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/suite/apps/plexisum/merge-prompt.js');

/** Declaration body of an exact standalone selector (comments stripped). */
function ruleBody(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return css.slice(open + 1, close);
}

test('merge prompt still emits its three labelled actions in one group', () => {
    assert.match(js, /plexisuite-merge-prompt-actions/);
    for (const label of ['Merge edits to server', 'Review locally', 'Discard']) {
        assert.ok(js.includes(`'${label}'`), `merge prompt still emits the ${label} button`);
    }
    assert.match(js, /btn btn-primary btn-sm/, 'merge button keeps the nowrap .btn styling');
});

test('the banner wraps so the action group can drop to its own line', () => {
    assert.match(ruleBody('.plexisuite-merge-prompt'), /flex-wrap:\s*wrap\s*;/);
});

test('narrower banners cap the actions group so its buttons wrap inside it', () => {
    const actions = ruleBody('.plexisuite-merge-prompt-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-shrink:\s*0\s*;/, 'the group keeps its non-shrinking base sizing');
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action group wraps its buttons under the cap');
    assert.match(actions, /max-width:\s*100%\s*;/, 'the action group can never exceed the banner width');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'internally wrapped buttons stay at the right edge');
});
