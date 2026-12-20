/**
 * Windows High Contrast / `forced-colors: active` typing-dots regression.
 *
 * `.typing-dots span` (features/messages.css) renders each of the three
 * animated typing dots as a 4px disc painted only with an author
 * `--text-muted` background and a border-radius: no border, no outline and no
 * text of its own. forced-colors collapses that fill to the system Canvas
 * colour, so the trio disappears and the indicator row reads as a static
 * label. messages.css now repaints the dots with the CanvasText system ink
 * inside a forced-colors block; normal theming is untouched.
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
const MARKER = '@media (forced-colors: active)';
const selector = '.typing-dots span';

/** Brace-balanced body of the block that opens at `from` (index of `{`). */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

/** Declaration body for an exact selector prelude (first match, grouped-safe). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    return blockBody(source, match.index + match[0].length - 1);
}

/** Body of the forced-colors block that mentions `sel`, or fail. */
function forcedColorsBlockFor(source, sel) {
    let from = 0;
    for (;;) {
        const at = source.indexOf(MARKER, from);
        assert.notEqual(at, -1, `no forced-colors block covers ${sel}`);
        const body = blockBody(source, at);
        if (body.includes(sel)) return { body, start: at };
        from = at + MARKER.length;
    }
}

test('normal-theme typing dots are an author fill with no surviving edge', () => {
    const base = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--text-muted\)\s*;/.test(base), true,
        'the dots rely on the author text-muted fill');
    assert.equal(/\bborder(-(top|right|bottom|left))?\s*:/.test(base), false,
        'the dots have no real border to survive forced-colors');
    assert.equal(/\boutline\s*:/.test(base), false,
        'the dots have no outline to survive forced-colors');
    assert.equal(/width:\s*4px\s*;/.test(base), true,
        'the 4px disc geometry is the documented base');
});

test('forced-colors repaints the typing dots with the CanvasText system ink', () => {
    const { body } = forcedColorsBlockFor(css, selector);
    assert.equal(/background:\s*CanvasText\s*;/.test(body), true,
        'CanvasText keeps the dots visible against the forced Canvas');
    assert.equal(body.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const { start } = forcedColorsBlockFor(css, selector);
    const baseIndex = css.indexOf(`${selector} {`);
    assert.equal(start > baseIndex, true,
        'the forced-colors block must come after the base rule so it wins the cascade');
    assert.equal(/background:\s*var\(--text-muted\)\s*;/.test(ruleFor(css, selector)), true,
        'the base rule still uses its original theme token');
});
