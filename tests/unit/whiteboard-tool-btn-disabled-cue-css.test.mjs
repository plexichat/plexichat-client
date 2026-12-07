/**
 * WCAG 1.4.1 (Use of Color) regression for disabled whiteboard tool buttons.
 *
 * `.whiteboard-tool-btn`'s base rule uses `border: none`, so the `:disabled`
 * state used `opacity: 0.35` alone to mute the button. Opacity conveys the
 * disabled state only through a brightness/colour difference, which a
 * colour-blind or low-vision sighted reader cannot rely on. The fix adds a
 * dashed outline as a shape cue; `outline` takes no layout space, so the
 * 30x30 tool button keeps its box and the enabled state is untouched.
 *
 * This test reads the stylesheet as text only (scalar/boolean, no DOM or deep
 * diffs) and is written to FAIL against the opacity-only version.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/whiteboard.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        // Skip a selector that is one item of a comma-grouped prelude.
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in whiteboard.css`);
}

test('disabled whiteboard tool button carries a dashed outline shape cue', () => {
    const rule = ruleFor('.whiteboard-tool-btn:disabled');
    assert.equal(
        /outline:\s*1px dashed var\(--border\b/.test(rule),
        true,
        'disabled state must add a token-backed dashed outline, not rely on opacity alone',
    );
});

test('disabled cue uses an existing token, no hard-coded colour literals', () => {
    const rule = ruleFor('.whiteboard-tool-btn:disabled');
    assert.equal(
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i.test(rule),
        false,
        'disabled styling must not introduce a magic colour value',
    );
});

test('the outline cue is scoped to :disabled only', () => {
    const base = ruleFor('.whiteboard-tool-btn');
    assert.equal(
        /outline/.test(base),
        false,
        'the enabled/base tool button must not carry the outline cue',
    );
});

test('the disabled button keeps its box (no border added to layout)', () => {
    const rule = ruleFor('.whiteboard-tool-btn:disabled');
    // The base rule sets `border: none`; a dashed border would expand the
    // 30x30 box by the medium border width. The cue must stay on `outline`,
    // which is layout-neutral.
    assert.equal(
        /border(-style|-width)?\s*:/.test(rule),
        false,
        'disabled state must not add a border that changes the button box',
    );
});

test('enabled hover affordance stays scoped away from disabled buttons', () => {
    assert.equal(
        css.includes('.whiteboard-tool-btn:hover:not(:disabled)'),
        true,
        'hover styling must exclude disabled buttons',
    );
    assert.equal(
        /\.whiteboard-tool-btn:hover\s*\{/.test(css),
        false,
        'there must be no unscoped hover rule that lifts disabled buttons',
    );
});
