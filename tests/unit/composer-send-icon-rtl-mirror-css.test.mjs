/**
 * Composer send-icon RTL mirror guard.
 *
 * The submit button renders the directional `ph-paper-plane-right` glyph.
 * The composer toolbar is a flex row, so it reorders with the writing
 * direction: under `dir=rtl` the send button sits at the left edge, but the
 * paper plane still points right - away from the edge it sends toward, and
 * into the message being typed. Mirroring the glyph under RTL keeps it
 * pointing at the inline end; LTR keeps the original icon.
 *
 * This test reads the stylesheet and the shell markup as text and asserts
 * the rule/property exists; it never builds a DOM (no happy-dom deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);
const appHtml = readFileSync(
    new URL('../../src/app.html', import.meta.url),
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
function ruleFor(css, selector) {
    const escaped = selector.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in buttons.css`);
    const open = css.indexOf('{', match.index);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    return css.slice(open + 1, blockEnd(css, open));
}

const mirrorRule = ruleFor(
    source,
    '[dir="rtl"] .composer .send-btn .ph-paper-plane-right',
);

test('send glyph is mirrored when the writing direction is RTL', () => {
    assert.match(
        mirrorRule,
        /transform:\s*scaleX\(-1\)\s*;/,
        'the paper-plane glyph must be mirrored under dir=rtl so it points ' +
        'at the inline end',
    );
});

test('send button still renders the directional paper-plane glyph', () => {
    const button = /<button[^>]*class="[^"]*\bsend-btn\b[^"]*"[^>]*>([\s\S]*?)<\/button>/.exec(appHtml);
    assert.ok(button, 'send button not found in app.html');
    assert.match(
        button[1],
        /ph-paper-plane-right/,
        'the mirror rule must target the glyph the send button actually uses',
    );
});
