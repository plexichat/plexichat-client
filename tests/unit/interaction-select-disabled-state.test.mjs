/**
 * Message bot interaction select menus — disabled-state regression.
 *
 * `renderSelectMenu()` maps a bot-supplied `disabled` flag onto the select's
 * `disabled` attribute, but `.interaction-select` set `cursor: pointer`
 * unconditionally and had no `:disabled` rule at all. A disabled menu
 * therefore kept the enabled pointer affordance and — unlike disabled
 * buttons — had no non-colour cue that its state had changed.
 *
 * Scalar/attribute source assertions only; no happy-dom DOM deep-diff
 * (see scripts/run-node-test.mjs for why deep diffs are unsafe here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/bot-interaction.js', import.meta.url),
    'utf8',
);

/** Declaration body of a simple class/pseudo-class rule in messages.css. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(escaped + '\\s*\\{([\\s\\S]*?)\\}').exec(source);
    assert.ok(match, `expected a \`${selector} { ... }\` rule in features/messages.css`);
    return match[1];
}

test('disabled interaction select drops the pointer affordance', () => {
    const body = ruleBody(CSS, '.interaction-select:disabled');
    assert.match(
        body,
        /cursor:\s*not-allowed/,
        'a disabled select must not invite clicks with a pointer cursor',
    );
});

test('disabled interaction select has a non-colour shape cue', () => {
    const body = ruleBody(CSS, '.interaction-select:disabled');
    assert.match(
        body,
        /border-style:\s*dashed/,
        'disabled state must switch the solid border to dashed, like disabled buttons',
    );
    assert.doesNotMatch(
        body,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'disabled cue must not introduce a magic colour value',
    );
});

test('the enabled select keeps its pointer affordance', () => {
    assert.match(
        ruleBody(CSS, '.interaction-select'),
        /cursor:\s*pointer/,
        'only the disabled state changes; the enabled menu is untouched',
    );
});

test('bot payloads can actually disable interaction selects', () => {
    assert.match(
        JS,
        /sel\.disabled\s*\?\s*'\s*disabled'\s*:/,
        'renderSelectMenu must pass through the bot-controlled disabled flag',
    );
});
