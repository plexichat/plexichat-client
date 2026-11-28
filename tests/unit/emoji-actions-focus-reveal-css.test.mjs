/**
 * Keyboard focus must reveal the server-emoji Copy/Delete toolbar.
 *
 * servers.css paints `#server-emoji-list .emoji-actions` at opacity: 0 and
 * only clears it on `.emoji-item:hover`, but the Copy + Delete buttons in
 * that toolbar are keyboard-focusable. Tabbing into one used to focus an
 * invisible control with an invisible focus outline. A `:focus-within`
 * reveal keeps the hover design while giving keyboard users a visible
 * target.
 *
 * Scalar CSS-contract check: read source as text and assert the declarations
 * exist. No happy-dom DOM construction and no deep diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/servers.css', import.meta.url)),
    'utf8',
);
const JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url)),
    'utf8',
);

/** Declaration block of an exact selector, with comments stripped. */
function ruleBody(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, `expected a \`${selector} { ... }\` rule in servers.css`);
    return match[2];
}

test('the toolbar really holds focusable Copy/Delete buttons', () => {
    assert.equal(/class="emoji-actions"[\s\S]{0,700}<button/.test(JS), true,
        'Copy/Delete buttons live inside .emoji-actions');
});

test('emoji actions start hidden and still reveal on hover', () => {
    assert.match(ruleBody('#server-emoji-list .emoji-actions'), /opacity:\s*0\s*;/,
        'base state hides the toolbar');
    assert.match(ruleBody('#server-emoji-list .emoji-item:hover .emoji-actions'), /opacity:\s*1\s*;/,
        'hover design is unchanged');
});

test('focus-within reveals the emoji action toolbar for keyboard users', () => {
    assert.match(ruleBody('#server-emoji-list .emoji-item:focus-within .emoji-actions'), /opacity:\s*1\s*;/,
        'focused row must show its action buttons');
});
