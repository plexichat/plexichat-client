/**
 * The inline "View audit log" link in an AutoMod tombstone was the only link
 * whose hover state REMOVED its underline: `.automod-audit-link` was underlined
 * at rest and `.automod-audit-link:hover { text-decoration: none; }` stripped
 * that cue, so hovering made it look like plain text. Every other link adds an
 * underline and/or brightens on hover. The hover must keep the underline and
 * change color using the established link-ink-hover token, not a magic value.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return text.length - 1;
}

/** Declaration block for an exact selector prelude. */
function ruleFor(selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in messages.css`);
    const open = css.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    return css.slice(open + 1, blockEnd(css, open));
}

test('automod audit link keeps its underline at rest', () => {
    assert.match(
        ruleFor('.automod-audit-link'),
        /text-decoration:\s*underline\s*;/,
        'the inline audit link must stay underlined so it reads as a link',
    );
});

test('automod audit link brightens on hover instead of losing its underline', () => {
    const hover = ruleFor('.automod-audit-link:hover');
    assert.match(
        hover,
        /color:\s*var\(--accent-ink-hover\)\s*;/,
        'hover must use the established --accent-ink-hover token for a color change',
    );
    assert.doesNotMatch(
        hover,
        /text-decoration:\s*none\s*;/,
        'hover must not strip the underline (the link cue)',
    );
});
