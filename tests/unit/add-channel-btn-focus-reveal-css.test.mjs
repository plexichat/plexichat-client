/**
 * Keyboard focus must reveal the channel-category Create Channel button.
 *
 * sidebar.css paints `.channel-category .add-channel-btn` at opacity: 0 and
 * only clears it on `.channel-category:hover`, but the button is
 * keyboard-focusable. Tabbing into it used to focus an invisible control with
 * an invisible focus outline. A `:focus-within` reveal keeps the hover design
 * while giving keyboard users a visible target.
 *
 * Scalar CSS-contract check: read the stylesheet as text and assert the
 * declarations exist. No happy-dom DOM construction and no deep diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'layout/sidebar.css'),
    'utf8',
);

/** Declaration body of an exact selector, with comments stripped. */
function ruleBody(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, `expected a \`${selector} { ... }\` rule in sidebar.css`);
    return match[2];
}

test('add-channel button starts hidden and still reveals on hover', () => {
    assert.match(ruleBody('.channel-category .add-channel-btn'), /opacity:\s*0\s*;/,
        'base state hides the button');
    assert.match(ruleBody('.channel-category:hover .add-channel-btn'), /opacity:\s*1\s*;/,
        'hover design is unchanged');
});

test('focus-within reveals the add-channel button for keyboard users', () => {
    assert.match(ruleBody('.channel-category:focus-within .add-channel-btn'), /opacity:\s*1\s*;/,
        'focused category must show its Create Channel button');
});
