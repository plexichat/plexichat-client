/**
 * Composer send button — disabled-state contrast regression.
 *
 * `.composer .send-btn` (app.html: `<button class="icon-btn send-btn">`) is
 * disabled while a send is in flight (listeners-composer.js `setComposerBusy`),
 * but unlike `.btn` it had no `:disabled` styling: it kept its accent fill and
 * hover lift, so the busy button still read as clickable. This reads the CSS as
 * text and asserts a token-backed disabled rule exists — no happy-dom DOM
 * diffing, just a scalar CSS-contract check (see tooltip-border-contrast.test).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));
const JS_DIR = fileURLToPath(new URL('../../src/js', import.meta.url));

const BUTTONS_CSS = fs.readFileSync(
    path.join(CSS_DIR, 'components/buttons.css'),
    'utf8',
);
const COMPOSER_JS = fs.readFileSync(
    path.join(JS_DIR, 'app/listeners-composer.js'),
    'utf8',
);

/** Declaration body of the `.composer .send-btn:disabled` rule (incl. :hover companion). */
function composerSendDisabledRule(source) {
    const match = /\.composer \.send-btn:disabled(?:,\s*\.composer \.send-btn:disabled:hover)?\s*\{([\s\S]*?)\}/m.exec(source);
    assert.ok(match, 'expected a `.composer .send-btn:disabled { ... }` rule in components/buttons.css');
    return match[1];
}

test('composer send button has an explicit disabled rule', () => {
    const rule = composerSendDisabledRule(BUTTONS_CSS);
    assert.match(rule, /background:\s*var\(--bg-tertiary\)/, 'disabled fill must use the --bg-tertiary surface token');
    assert.match(rule, /color:\s*var\(--text-muted\)/, 'disabled icon must use the --text-muted token');
    assert.match(rule, /cursor:\s*not-allowed/, 'disabled cursor must advertise the state');
});

test('disabled rule cancels the enabled hover lift/glow', () => {
    const rule = composerSendDisabledRule(BUTTONS_CSS);
    assert.match(rule, /transform:\s*none/, 'must neutralise the :hover translateY/scale lift');
    assert.match(rule, /box-shadow:\s*none/, 'must neutralise the :hover accent glow');
});

test('disabled send button carries a non-colour shape cue', () => {
    const rule = composerSendDisabledRule(BUTTONS_CSS);
    // The disabled fill/icon are muted through colour tokens alone, leaving
    // colour-blind and low-vision users no way to tell the busy state from the
    // enabled accent button. A dashed border is a shape cue that survives
    // without colour perception; it is scoped to :disabled so the enabled
    // button is untouched.
    assert.match(
        rule,
        /border:\s*1px dashed var\(--border-strong\)/,
        'disabled state must add a dashed border, not rely on muted colour alone',
    );
});

test('disabled styling uses tokens/keywords, not hard-coded colour literals', () => {
    const rule = composerSendDisabledRule(BUTTONS_CSS);
    assert.doesNotMatch(
        rule,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'disabled styling must not introduce a magic colour value',
    );
});

test('the JS actually disables the composer submit button while busy', () => {
    // The CSS rule above only matters because the composer toggles `disabled`
    // in flight; guard that contract so the styling cannot silently rot.
    assert.match(
        COMPOSER_JS,
        /composerSubmitButton\.disabled\s*=\s*isBusy/,
        'setComposerBusy must toggle the submit button disabled state',
    );
});
