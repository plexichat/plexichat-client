/**
 * Keyboard focus must reveal the server role action toolbar.
 *
 * members.css paints `.role-actions` at opacity: 0 and only clears it on
 * `.role-item:hover`, but the Edit/Delete icon buttons in that container are
 * keyboard-focusable. Tabbing into one used to focus an invisible control with
 * an invisible focus outline. A `.role-item:focus-within` reveal keeps the
 * hover design while giving keyboard users a visible focus target.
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
    path.join(
        fileURLToPath(new URL('../../src/css', import.meta.url)),
        'features/members.css',
    ),
    'utf8',
);

function ruleBody(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(CSS);
    assert.ok(match, `expected a \`${selector} { ... }\` rule in members.css`);
    return match[2];
}

test('role actions start hidden and reveal on hover', () => {
    assert.match(ruleBody('.role-actions'), /opacity:\s*0\s*;/, 'base state hides the toolbar');
    assert.match(ruleBody('.role-item:hover .role-actions'), /opacity:\s*1\s*;/, 'hover still reveals it');
});

test('focus-within reveals the role action toolbar for keyboard users', () => {
    const rule = ruleBody('.role-item:focus-within .role-actions');
    assert.match(rule, /opacity:\s*1\s*;/, 'focused row must show its action buttons');
});
