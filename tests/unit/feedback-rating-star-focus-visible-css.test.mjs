// Regression: the Feedback rating stars are focusable custom controls
// (role="button", tabindex="0" set in settings/feedback/index.js) with a
// `:hover` warm-ink cue and `cursor: pointer`, but no `:focus-visible` rule
// of their own. This is a scalar CSS-contract check: read the stylesheet
// as text and assert declarations; no happy-dom DOM build or deep diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');

/** Declaration body of an exact selector, comments stripped. */
function ruleBody(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, "expected a " + selector + " { ... } rule in settings.css");
    return match[2];
}

test('feedback rating stars gain a token-backed focus-visible ring', () => {
    const body = ruleBody('.rating-stars .star:focus-visible');
    assert.match(body, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.match(body, /outline:\s*none\s*;/,
        'global outline is suppressed so only the layered token ring shows');
});

test('focus ring is geometry-neutral and the pointer cue is intact', () => {
    const body = ruleBody('.rating-stars .star:focus-visible');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(body), false,
        'focus rule must not reflow the star');
    assert.match(ruleBody('.rating-stars .star'), /cursor:\s*pointer\s*;/,
        'pointer affordance is unchanged');
    assert.equal(css.includes('.rating-stars .star:hover'), true, 'hover cue still present');
    assert.equal(css.includes('.rating-stars .star.hover'), true, 'JS hover state still styled');
});
