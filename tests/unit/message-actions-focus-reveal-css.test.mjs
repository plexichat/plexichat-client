/**
 * Keyboard focus must reveal the message hover action toolbar in every theme.
 *
 * The default Next layout sets `opacity: 0` on `.message-actions` and only
 * clears it on `.message:hover`, so tabbing into the react/reply/edit/delete
 * buttons hits an invisible toolbar whose focus outlines are invisible too.
 * The base messages.css explicitly reveals on `.message:focus-within`, so the
 * theme override is a regression for keyboard users. utilities/responsive.css
 * (imported after the theme layer) restores the reveal for all themes and
 * marks the focused toolbar with the existing --accent border token — a clear
 * focus cue with no new magic colour.
 *
 * Scalar CSS-contract check: read the stylesheet as text and assert the
 * declarations exist. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'utilities/responsive.css'),
    'utf8',
);

/** Declaration body of the `.message:focus-within .message-actions { ... }` rule. */
function focusRevealRule(source) {
    const match = /(^|\})\s*\.message:focus-within\s+\.message-actions\s*\{([\s\S]*?)\}/m.exec(source);
    assert.ok(match, 'expected a `.message:focus-within .message-actions { ... }` rule in responsive.css');
    return match[2];
}

test('focus-within reveals the message action toolbar', () => {
    const rule = focusRevealRule(CSS);
    assert.match(rule, /opacity:\s*1\s*;/, 'toolbar must set opacity:1 so focused buttons are visible');
    assert.match(
        rule,
        /transform:\s*translateY\(0\)\s*;/,
        'toolbar must reset the Next-theme translateY offset on focus',
    );
});

test('focused toolbar uses the existing accent token for its border cue', () => {
    const rule = focusRevealRule(CSS);
    assert.match(
        rule,
        /border-color:\s*var\(--accent\)\s*;/,
        'focused toolbar border must use var(--accent)',
    );
    assert.doesNotMatch(
        rule,
        /border-color[^;]*#(?:[0-9a-f]{3,8})\b|border-color[^;]*oklch\(|border-color[^;]*rgb\(/i,
        'focused toolbar border must not use a hard-coded colour literal',
    );
});
