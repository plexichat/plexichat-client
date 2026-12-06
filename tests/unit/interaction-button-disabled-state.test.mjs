/**
 * Message interaction buttons — disabled-state regression.
 *
 * Bot message components render `<button class="interaction-button">` and can
 * mark them `disabled` (bot-interaction.js: `btn.disabled ? ' disabled' : ''`).
 * The disabled rule used opacity alone, so a colour-blind or low-vision user
 * could not tell a disabled action from an enabled one. This reads the CSS as
 * text and asserts a token-backed, non-colour shape cue exists on the disabled
 * state while the enabled hover affordance stays scoped away from it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));
const JS_DIR = fileURLToPath(new URL('../../src/js', import.meta.url));

const MESSAGES_CSS = fs.readFileSync(
    path.join(CSS_DIR, 'features/messages.css'),
    'utf8',
);
const BOT_INTERACTION_JS = fs.readFileSync(
    path.join(JS_DIR, 'bot-interaction.js'),
    'utf8',
);

/** Declaration body of the `.interaction-button:disabled` rule. */
function interactionButtonDisabledRule(source) {
    const match = /\.interaction-button:disabled\s*\{([\s\S]*?)\}/m.exec(source);
    assert.ok(match, 'expected a `.interaction-button:disabled { ... }` rule in features/messages.css');
    return match[1];
}

test('disabled interaction button carries a non-colour shape cue', () => {
    const rule = interactionButtonDisabledRule(MESSAGES_CSS);
    // Opacity/colour alone leaves no way to perceive the disabled state
    // without colour perception. A dashed border is a shape cue that survives
    // it, and is scoped to :disabled so the enabled button is untouched.
    assert.match(
        rule,
        /border-style:\s*dashed/,
        'disabled state must switch the solid border to dashed, not rely on muted colour/opacity alone',
    );
});

test('disabled styling uses tokens/keywords, not hard-coded colour literals', () => {
    const rule = interactionButtonDisabledRule(MESSAGES_CSS);
    assert.doesNotMatch(
        rule,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'disabled styling must not introduce a magic colour value',
    );
});

test('the enabled hover lift stays scoped away from disabled buttons', () => {
    assert.match(
        MESSAGES_CSS,
        /\.interaction-button:hover:not\(:disabled\)/,
        'hover lift must exclude disabled buttons',
    );
    assert.doesNotMatch(
        MESSAGES_CSS,
        /\.interaction-button:hover\s*\{/,
        'there must be no unscoped `.interaction-button:hover` rule that lifts disabled buttons',
    );
});

test('bot payloads can actually disable interaction buttons', () => {
    // The CSS rule only matters because bot components toggle `disabled`.
    assert.match(
        BOT_INTERACTION_JS,
        /btn\.disabled\s*\?\s*'\s*disabled'\s*:/,
        'renderButton must pass through the bot-controlled disabled flag',
    );
});
