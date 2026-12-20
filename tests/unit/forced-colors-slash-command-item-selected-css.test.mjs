/**
 * Windows High Contrast / `forced-colors: active` slash-command menu
 * selected-row regression.
 *
 * The composer's slash-command listbox keeps focus in the textarea and moves
 * the keyboard cursor with `.selected` + `aria-selected` on the row. That row
 * is marked only by an author `--bg-hover` wash and an inset box-shadow bar.
 * forced-colors collapses the wash to the system Canvas colour and drops the
 * shadow, so the selected command becomes visually identical to its siblings
 * while Enter still runs it. messages.css now draws a Highlight outline for
 * the selected row inside a forced-colors block, leaving the normal theme
 * alone. This is the slash-command sibling of the already-fixed @mention
 * autocomplete row (components/mentions.css).
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no
 * DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);

const selected = '.slash-command-menu .autocomplete-item.selected';

/** Declaration body for an exact selector prelude (brace-balanced). The
 *  prelude appears in a shared rule, a standalone rule and the
 *  forced-colors block, so callers choose the occurrence they mean. */
function ruleAt(source, sel, occurrence = 0) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = [...source.matchAll(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`, 'g'))];
    assert.ok(matches[occurrence], `${sel} (occurrence ${occurrence}) not found`);
    const open = matches[occurrence].index + matches[occurrence][0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

/** Declaration bodies of every `@media (forced-colors: active)` block. */
function forcedColorsBlocks(source) {
    const blocks = [];
    let from = 0;
    for (;;) {
        const start = source.indexOf('@media (forced-colors: active)', from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors media block');
        blocks.push(source.slice(open + 1, end));
        from = end + 1;
    }
    assert.ok(blocks.length > 0,
        'expected a forced-colors media block in messages.css');
    return blocks;
}

test('normal-theme selected row is colour-only with a shadow bar', () => {
    const shared = ruleAt(css, selected, 0);
    assert.equal(/background:\s*var\(--bg-hover\)\s*;/.test(shared), true,
        'the selected row shares the hover wash');

    const own = ruleAt(css, selected, 1);
    assert.equal(/box-shadow:\s*inset\s+3px\s+0\s+0/.test(own), true,
        'the only shape cue is an inset box-shadow');
    assert.equal(/outline\s*:/.test(own), false,
        'the normal-theme selected rule sets no outline of its own');
    assert.equal(/border\s*:/.test(own), false,
        'the normal-theme selected rule sets no border either');
});

test('forced-colors outlines the selected row with a system colour', () => {
    const block = forcedColorsBlocks(css).find((candidate) => candidate.includes(selected));
    assert.ok(block, `${selected} is covered by the forced-colors rule`);
    assert.equal(/outline:\s*2px\s+solid\s+Highlight\s*;/.test(block), true,
        'a Highlight edge keeps the selected row distinct on uniform Canvas');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the inset offset keeps the ring inside the menu scrollport');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const baseIndex = css.indexOf(`${selected} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base rules');

    const shared = ruleAt(css, selected, 0);
    assert.equal(/background:\s*var\(--bg-hover\)\s*;/.test(shared), true,
        'the base rule still uses its original theme token for background');
    const own = ruleAt(css, selected, 1);
    assert.equal(/box-shadow:\s*inset\s+3px\s+0\s+0\s+var\(--accent\)\s*;/.test(own), true,
        'the base rule still uses its original theme token for the shape cue');
});
