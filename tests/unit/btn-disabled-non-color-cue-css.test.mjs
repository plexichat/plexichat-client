/**
 * Base `.btn` disabled-state — non-colour cue regression.
 *
 * `.btn:disabled` relied on `opacity` alone, so colour-blind and low-vision
 * users could not tell a disabled action from an enabled one. This reads the
 * CSS as text and asserts a token-backed dashed outline exists on the
 * disabled state while the enabled button is untouched (no DOM diffing, just
 * a scalar CSS-contract check — cf. composer-send-disabled-state.test).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));

const BUTTONS_CSS = fs.readFileSync(
    path.join(CSS_DIR, 'components/buttons.css'),
    'utf8',
);

/** Declaration body of the `.btn:disabled` rule. */
function btnDisabledRule(source) {
    const match = /\.btn:disabled\s*\{([\s\S]*?)\}/m.exec(source);
    assert.ok(match, 'expected a `.btn:disabled { ... }` rule in components/buttons.css');
    return match[1];
}

test('disabled base button carries a non-colour shape cue', () => {
    const rule = btnDisabledRule(BUTTONS_CSS);
    // Opacity/colour alone leaves no way to perceive the disabled state
    // without colour perception. A dashed outline is a shape cue that
    // survives it, scoped to :disabled so the enabled button is untouched.
    assert.match(
        rule,
        /outline:\s*1px dashed var\(--border-strong\)/,
        'disabled state must add a dashed outline, not rely on opacity alone',
    );
});

test('the dashed cue is scoped to :disabled only', () => {
    assert.doesNotMatch(
        BUTTONS_CSS,
        /\.btn\s*\{[^}]*outline:\s*1px dashed/m,
        'the dashed outline must not be applied to the enabled .btn base rule',
    );
});

test('disabled styling uses tokens, not hard-coded colour literals', () => {
    const rule = btnDisabledRule(BUTTONS_CSS);
    assert.doesNotMatch(
        rule,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'disabled styling must not introduce a magic colour value',
    );
});
