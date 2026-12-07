/**
 * In-message Join Server button — successful join state regression.
 *
 * `MessageParser.renderServerInviteEmbed()` renders the unjoined action as
 * `.btn.btn-primary.btn-sm.join-server-btn`. Both click handlers
 * (messages.js and message-parser.js) add a `.success` class to that button
 * when `joinServer()` resolves and swap its label to "Joined!". No rule in the
 * committed cascade targeted `.join-server-btn.success`, so the button kept
 * the primary accent fill — a completed action still reading as an actionable
 * invite. Assert a minimal token-backed success fill/ink rule exists using
 * existing design tokens.
 *
 * Scalar CSS/JS text assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/buttons.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const MESSAGES_JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/messages.js', import.meta.url)),
    'utf8',
);
const PARSER_JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-parser.js', import.meta.url)),
    'utf8',
);

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
    const start = CSS.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return CSS.slice(open + 1, close);
}

test('the success state class is emitted by both join handlers', () => {
    assert.match(MESSAGES_JS, /join-server-btn/, 'messages.js must bind .join-server-btn');
    assert.match(MESSAGES_JS, /classList\.add\(['"]success['"]\)/, 'messages.js must add .success on a successful join');
    assert.match(PARSER_JS, /join-server-btn/, 'message-parser.js must bind .join-server-btn');
    assert.match(PARSER_JS, /classList\.add\(['"]success['"]\)/, 'message-parser.js must add .success on a successful join');
    assert.match(PARSER_JS, /btn btn-primary btn-sm join-server-btn/, 'base button carries .btn-primary');
});

test('.join-server-btn.success has a token-backed success fill and ink', () => {
    const rule = blockStartingWith('.join-server-btn.success');
    assert.match(rule, /background:\s*var\(--color-success\)\s*;/, 'token-backed success fill');
    assert.match(rule, /color:\s*var\(--bg-primary\)\s*;/, 'theme-aware page ink on the fill');
});

test('the success-state rule uses existing tokens only, no colour literals', () => {
    const rule = blockStartingWith('.join-server-btn.success');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, 'no hardcoded colour in the new rule');
});

test('existing button variants and states remain intact', () => {
    assert.match(blockStartingWith('.btn-primary'), /background:\s*var\(--color-primary\)/, 'btn-primary preserved');
    assert.match(blockStartingWith('.btn-success'), /background:\s*var\(--color-success\)/, 'btn-success preserved');
    assert.match(blockStartingWith('.btn:disabled'), /outline:\s*1px dashed var\(--border-strong\)/, 'disabled cue preserved');
});
