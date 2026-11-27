/**
 * Bookmark remove-button busy-state styling.
 *
 * showBookmarksModal()'s delegated remove handler sets `disabled` and
 * `aria-busy="true"` on `.feature-item-remove` while the DELETE is in flight
 * (see tests/unit/bookmark-remove-in-flight.test.mjs). That is a concrete state
 * emitted by the app JS, but bookmarks.css had no rule for it in normal themes
 * (only reset.css's forced-colors fallback), so the busy control kept its
 * enabled pointer and its bare red `:hover` ink.
 *
 * The fix gives the busy/disabled state a token-backed surface, a dashed
 * border (a non-colour cue) and a not-allowed cursor, with `:hover`
 * companions that override the base red hover rule. Static CSS assertions
 * only -- string/scalar facts, no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/bookmarks.css', import.meta.url),
    'utf8',
);
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block of the first rule whose prelude contains `needle`. */
function blockContaining(needle) {
    const at = plain.indexOf(needle);
    assert.notEqual(at, -1, `${needle} not found in bookmarks.css`);
    const open = plain.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block after ${needle}`);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced declaration block after ${needle}`);
}

test('the JS-applied busy state has a matching CSS rule', () => {
    assert.ok(
        plain.includes('#bookmarks-list .feature-item-remove:disabled'),
        'a :disabled rule for the bookmark remove button must exist',
    );
    assert.ok(
        plain.includes("#bookmarks-list .feature-item-remove[aria-busy='true']"),
        "an [aria-busy='true'] rule for the bookmark remove button must exist",
    );
    assert.ok(
        plain.includes('#bookmarks-list .feature-item-remove:disabled:hover'),
        'the :disabled:hover companion must override the base red hover rule',
    );
});

test('busy/disabled state uses theme tokens and a non-colour cue', () => {
    for (const needle of [
        '#bookmarks-list .feature-item-remove:disabled',
        "#bookmarks-list .feature-item-remove[aria-busy='true']",
    ]) {
        const block = blockContaining(needle);
        assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/, `${needle}: background token`);
        assert.match(block, /border:\s*1px dashed var\(--border-strong\)\s*;/, `${needle}: dashed border cue`);
        assert.match(block, /color:\s*var\(--text-muted\)\s*;/, `${needle}: muted ink token`);
        assert.match(block, /cursor:\s*not-allowed\s*;/, `${needle}: not-allowed cursor`);
        assert.doesNotMatch(block, /#ef4444|rgb\(/, `${needle}: no bare low-contrast colour`);
    }
});

test('the base hover rule stays intact for the enabled control', () => {
    const hover = blockContaining('#bookmarks-list .feature-item-remove:hover');
    assert.match(hover, /background:/);
    assert.match(hover, /color:/);
});
