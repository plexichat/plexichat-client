/**
 * Friend-action accept button — disabled-state non-colour cue regression.
 *
 * `.friend-actions .btn-accept:disabled` relied on `opacity` alone, so a
 * colour-blind or low-vision user could not tell a disabled action from an
 * enabled one. This reads the CSS as text and asserts a token-backed dashed
 * outline exists on the disabled state while the enabled button is untouched
 * (scalar CSS-contract check — cf. btn-disabled-non-color-cue-css.test).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));
const FRIENDS_CSS = fs.readFileSync(
    path.join(CSS_DIR, 'features/friends.css'),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    const start = FRIENDS_CSS.indexOf(marker);
    assert.ok(start !== -1, `expected a \`${selector} { ... }\` rule in features/friends.css`);
    let depth = 0;
    for (let i = start + marker.length - 1; i < FRIENDS_CSS.length; i++) {
        const ch = FRIENDS_CSS[i];
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return FRIENDS_CSS.slice(start + marker.length, i);
        }
    }
    assert.fail(`unterminated rule: ${selector}`);
}

test('disabled friend accept button carries a non-colour shape cue', () => {
    const rule = ruleFor('.friend-actions .btn-accept:disabled');
    assert.match(
        rule,
        /outline:\s*1px dashed var\(--border-strong\)/,
        'disabled state must add a dashed outline, not rely on opacity alone',
    );
    assert.match(
        rule,
        /outline-offset:\s*-1px/,
        'the dashed outline should be inset so it stays layout-neutral',
    );
});

test('the dashed cue is scoped to :disabled only', () => {
    assert.doesNotMatch(
        ruleFor('.friend-actions .btn-accept'),
        /dashed/,
        'the enabled base rule must not carry the dashed cue',
    );
    assert.doesNotMatch(
        FRIENDS_CSS,
        /\.friend-actions \.btn-accept:hover\s*\{[^}]*dashed/m,
        'the enabled hover rule must not carry the dashed cue',
    );
});

test('disabled styling uses tokens, not hard-coded colour literals', () => {
    const rule = ruleFor('.friend-actions .btn-accept:disabled');
    assert.doesNotMatch(
        rule,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'disabled styling must not introduce a magic colour value',
    );
});
