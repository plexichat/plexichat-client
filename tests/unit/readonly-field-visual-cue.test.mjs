/**
 * Scalar guard for the read-only field visual-state cue.
 *
 * Three committed text inputs carry the `readonly` attribute (invite link in
 * app.html, custom-status emoji in settings.html, generated share link in
 * plexistash/sharing.js) but the committed stylesheet had no `:read-only`
 * rule at all, so a read-only field rendered byte-for-byte like an editable
 * one. `src/css/components/inputs.css` now gives text-entry read-only fields
 * a token-backed muted surface, muted ink, a default cursor and a dashed edge.
 *
 * String/scalar assertions only — no DOM, no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/inputs.css', import.meta.url)),
    'utf8',
);
const app = fs.readFileSync(
    fileURLToPath(new URL('../../src/app.html', import.meta.url)), 'utf8');
const settings = fs.readFileSync(
    fileURLToPath(new URL('../../src/settings.html', import.meta.url)), 'utf8');
const sharing = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/suite/apps/plexistash/sharing.js', import.meta.url)), 'utf8');
const vars = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/base/variables.css', import.meta.url)), 'utf8');

const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

function readOnlyBlock() {
    const marker = 'input[type="text"]:read-only';
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, 'missing read-only field rule');
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, 'unbalanced read-only field rule');
    return plain.slice(open + 1, close);
}

test('committed markup really renders read-only text inputs (non-vacuity)', () => {
    assert.match(app, /id="invite-link"[\s\S]{0,200}?\breadonly\b/,
        'invite link field is committed as readonly');
    assert.match(settings, /id="custom-emoji"[\s\S]{0,200}?\breadonly\b/,
        'custom-status emoji field is committed as readonly');
    assert.match(sharing, /input\.readOnly\s*=\s*true/,
        'PlexiStash share-link field is committed as read-only');
});

test('a read-only rule exists, scoped to text-entry inputs (not all inputs)', () => {
    assert.match(plain, /input\[type="text"\]:read-only/,
        'text inputs must get the read-only cue');
    assert.match(plain, /textarea:read-only/, 'read-only textareas too');
    assert.doesNotMatch(plain, /^\s*input:read-only\s*\{/m,
        'a bare input:read-only would also restyle checkboxes/radios/buttons');
});

test('read-only cue is token-backed with a non-colour edge and default cursor', () => {
    const block = readOnlyBlock();
    assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/, 'muted token surface');
    assert.match(block, /color:\s*var\(--text-secondary\)\s*;/, 'muted token ink');
    assert.match(block, /border-style:\s*dashed\s*;/, 'dashed edge is a non-colour cue');
    assert.match(block, /cursor:\s*default\s*;/, 'no text cursor on a non-editable field');
    assert.doesNotMatch(block, /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b|rgba?\(|\b(?:red|green|blue|white|black)\b/i,
        'the rule must not hard-code colours');
});

test('referenced design tokens exist in the theme variables', () => {
    assert.match(vars, /--bg-tertiary\s*:/, '--bg-tertiary is a real token');
    assert.match(vars, /--text-secondary\s*:/, '--text-secondary is a real token');
});
