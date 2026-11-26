// A11y regression: the "Pinned Messages" modal in message-actions.js renders
// its dismiss control as an icon-only <button> (a bare `&times;` glyph, no
// visible text). Before this fix it carried neither aria-label nor title, so
// assistive tech announced a bare "button" with no way to tell it closes the
// dialog. The repo's `lint:aria` only scans inline `icon-btn` JS, so this
// template-string control was never covered.
//
// Assertions are scalar/boolean source checks -- no DOM construction/diffing.
// They pin a pure label helper (safe across account switches) and the escaped
// aria-label/title on the button, and must fail on the unfixed source.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/modules/messages/message-actions.js', import.meta.url),
    'utf8',
);

/** The icon-only dismiss button template inside the Pinned Messages modal. */
function closeButtonTemplate() {
    const modal = SRC.match(/modal\.innerHTML = `[^`]*<h2>Pinned Messages<\/h2>[^`]*`/);
    if (!modal) return '';
    const btn = modal[0].match(/<button class="close-btn"[^>]*>[^<]*<\/button>/);
    return btn ? btn[0] : '';
}

test('the pinned messages modal has a pure, account-switch-safe close-label helper', () => {
    const helper = SRC.match(/function pinnedMessagesCloseLabel\(\)\s*\{[\s\S]*?\n\}/);
    assert.ok(helper, 'a shared helper keeps the dismiss label consistent and escapable');
    assert.doesNotMatch(
        helper[0],
        /window\.|globalThis\.|\blet\b|\bvar\b/,
        'helper must derive only from its own body (no shared/global state leaking between accounts)',
    );
});

test('escapeAttribute is reused from the message sanitize module', () => {
    assert.match(
        SRC,
        /import\s*\{[^}]*\bescapeAttribute\b[^}]*\}\s*from\s*['"][^'"]*message-sanitize\.js['"]/,
        'the label is attribute-escaped with the shared helper',
    );
});

test('the icon-only dismiss button carries an escaped aria-label and title', () => {
    const btn = closeButtonTemplate();
    assert.ok(btn, 'expected the icon-only dismiss button in the Pinned Messages modal');
    assert.match(
        btn,
        /aria-label="\$\{escapeAttribute\(pinnedMessagesCloseLabel\(\)\)\}"/,
        'aria-label uses the escaped helper',
    );
    assert.match(
        btn,
        /title="\$\{escapeAttribute\(pinnedMessagesCloseLabel\(\)\)\}"/,
        'title mirrors the label so mouse users get the same hint',
    );
    assert.match(
        btn,
        /^<button class="close-btn"[^>]*>&times;<\/button>$/,
        'button stays icon-only: original glyph and class kept, no visible text added, no restyle',
    );
});
