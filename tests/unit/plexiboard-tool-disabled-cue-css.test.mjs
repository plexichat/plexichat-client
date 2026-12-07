/**
 * WCAG 1.4.1 (Use of Color) regression for disabled PlexiBoard tool buttons.
 *
 * Read-only boards disable every canvas tool (`readonly.js` marks each
 * `.plexiboard-tool` natively disabled and `aria-disabled="true"`), but the
 * committed `:disabled` rule used `opacity: 0.45` alone. Opacity conveys the
 * state only through a brightness/colour difference, which a colour-blind or
 * low-vision sighted reader cannot rely on - the same gap the active state
 * closed with a check glyph. The fix adds a dashed outline as a shape cue;
 * `outline` takes no layout space, so the 52px tool keeps its box and the
 * enabled/active states are untouched.
 *
 * This test reads the stylesheet and the read-only enforcer as text only
 * (scalar/boolean, no DOM or deep diffs) and is written to FAIL against the
 * opacity-only version.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
    'utf8',
);
const readonly = readFileSync(
    new URL('../../src/js/suite/apps/plexiboard/readonly.js', import.meta.url),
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
    throw new Error(`${selector} not found in artifacts.css`);
}

test('read-only mode really disables every PlexiBoard tool', () => {
    assert.match(
        readonly,
        /querySelectorAll\('\[data-board-tool\], \.plexiboard-tool, \.plexiboard-undo, \.plexiboard-redo'\)/,
        'the enforcer must select the tool buttons',
    );
    assert.match(readonly, /control\.disabled = true;/, 'tools are natively disabled');
    assert.match(
        readonly,
        /control\.setAttribute\('aria-disabled', 'true'\);/,
        'tools are also marked aria-disabled',
    );
});

test('disabled PlexiBoard tool carries a dashed outline shape cue', () => {
    const rule = ruleFor('.plexiboard-tool:disabled');
    assert.equal(
        /outline:\s*1px dashed var\(--border-strong\)/.test(rule),
        true,
        'disabled state must add a token-backed dashed outline, not rely on opacity alone',
    );
});

test('disabled cue uses an existing token, no hard-coded colour literals', () => {
    const rule = ruleFor('.plexiboard-tool:disabled');
    assert.equal(
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i.test(rule),
        false,
        'disabled styling must not introduce a magic colour value',
    );
});

test('the outline cue is scoped to :disabled only', () => {
    const base = ruleFor('.plexiboard-tool');
    assert.equal(
        /outline/.test(base),
        false,
        'the enabled/base tool button must not carry the outline cue',
    );
    const active = ruleFor('.plexiboard-tool.is-active');
    assert.equal(
        /outline/.test(active),
        false,
        'the active tool keeps its existing shape cue, not the disabled outline',
    );
});

test('the disabled button keeps its box (no border added to layout)', () => {
    const rule = ruleFor('.plexiboard-tool:disabled');
    assert.equal(
        /border(-style|-width)?\s*:/.test(rule),
        false,
        'disabled state must not add a border that changes the button box',
    );
});

test('enabled hover affordance stays scoped away from disabled tools', () => {
    assert.equal(
        css.includes('.plexiboard-tool:hover:not(:disabled)'),
        true,
        'hover styling must exclude disabled tools',
    );
    assert.equal(
        /\.plexiboard-tool:hover\s*\{/.test(css),
        false,
        'there must be no unscoped hover rule that lifts disabled tools',
    );
});
