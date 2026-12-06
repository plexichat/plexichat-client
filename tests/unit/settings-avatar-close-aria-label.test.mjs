// A11y regression: the "Edit Avatar" preview modal in settings renders its
// dismiss control as an icon-only <button> (a `ph-x` glyph, no visible text).
// Before this fix it carried neither aria-label nor title, so assistive tech
// announced a bare "button" with no way to tell it closes the dialog. The
// repo's `lint:aria` only scans inline `icon-btn` JS, so this template-string
// control was never covered.
//
// Assertions are scalar/boolean source checks -- no DOM construction/diffing.
// They pin a pure label helper (safe across account switches) and the escaped
// aria-label/title on the button, and must fail on the unfixed source.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/settings/profile/index.js', import.meta.url),
    'utf8',
);

/** The icon-only dismiss button template inside the avatar preview modal. */
function closeButtonTemplate() {
    const match = SRC.match(/<button class="close-btn"[^>]*><i class="ph ph-x"><\/i><\/button>/);
    return match ? match[0] : '';
}

test('the avatar editor has a pure, account-switch-safe close-label helper', () => {
    assert.match(
        SRC,
        /function avatarEditorCloseLabel\(\)/,
        'a shared helper keeps the dismiss label consistent and escapable',
    );
    const start = SRC.indexOf('function avatarEditorCloseLabel(');
    const helper = SRC.slice(start, start + 400);
    assert.doesNotMatch(
        helper,
        /window\.|globalThis\.|\blet\b|\bvar\b/,
        'helper must derive only from its own body (no shared/global state leaking between accounts)',
    );
});

test('escapeAttribute is reused from the sanitize module', () => {
    assert.match(
        SRC,
        /import\s*\{[^}]*\bescapeAttribute\b[^}]*\}\s*from\s*['"][^'"]*sanitize\.js['"]/,
        'the label is attribute-escaped with the shared helper',
    );
});

test('the icon-only dismiss button carries an escaped aria-label and title', () => {
    const btn = closeButtonTemplate();
    assert.ok(btn, 'expected the icon-only dismiss button in the avatar preview modal');
    assert.match(
        btn,
        /aria-label="\$\{escapeAttribute\(avatarEditorCloseLabel\(\)\)\}"/,
        'aria-label uses the escaped helper',
    );
    assert.match(
        btn,
        /title="\$\{escapeAttribute\(avatarEditorCloseLabel\(\)\)\}"/,
        'title mirrors the label so mouse users get the same hint',
    );
    assert.doesNotMatch(btn, />[^<]+</, 'button stays icon-only (no visible text added, no restyle)');
});
