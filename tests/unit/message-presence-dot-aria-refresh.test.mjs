// Regression: the avatar presence dot's accessible name is painted once from
// the resolved status class, but updatePresenceInDOM() refreshed only the
// dot's className when a live presence event landed. The retained node kept
// announcing the previous status (e.g. "Online" after the user went Away)
// until the whole row was rebuilt. The in-place refresh now writes the name
// from the same canonical helper used at paint time.
//
// Scalar/source assertions only: no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const RENDERER = readFileSync(
    new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url), 'utf8',
);
const UI = readFileSync(
    new URL('../../src/js/modules/messages/message-ui.js', import.meta.url), 'utf8',
);

function functionBody(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `expected ${signature}`);
    const open = src.indexOf('{', start);
    assert.notEqual(open, -1, `expected a body for ${signature}`);
    let depth = 0;
    for (let i = open; i < src.length; i += 1) {
        if (src[i] === '{') depth += 1;
        else if (src[i] === '}') {
            depth -= 1;
            if (depth === 0) return src.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated body for ${signature}`);
}

test('renderer paints the retained presence dot with a status-derived name', () => {
    assert.ok(RENDERER.includes('function presenceDotLabel(status)'),
        'canonical status-to-label helper exists');
    assert.ok(RENDERER.includes('role="img" aria-label="${escapeAttribute(presenceDotLabel(presenceClass))}"'),
        'paint path names the retained node from the resolved status');
});

test('renderer exposes that helper for the in-place refresh path', () => {
    const objectAt = RENDERER.indexOf('const MessageRenderer = {');
    assert.notEqual(objectAt, -1, 'MessageRenderer object exists');
    const methodAt = RENDERER.indexOf('    presenceDotLabel(status) {', objectAt);
    assert.notEqual(methodAt, -1, 'MessageRenderer exposes the helper as a method');
    const snippet = RENDERER.slice(methodAt, methodAt + 120);
    assert.ok(snippet.includes('return presenceDotLabel(status);'),
        'the method delegates to the canonical helper, not duplicate wording');
});

test('updatePresenceInDOM refreshes the accessible name with the class', () => {
    const body = functionBody(UI, 'updatePresenceInDOM(authorId, authorIds = null) {');
    assert.ok(body.includes('sanitizePresenceClass(status)'), 'live status still normalised');
    assert.ok(body.includes('dot.className = className'), 'visual class still refreshed in place');
    assert.ok(body.includes("dot.setAttribute('aria-label', MessageRenderer.presenceDotLabel(presenceClass))"),
        'the retained dot name is refreshed from the same helper at paint time');
});

test('renderer source remains parseable (attachment docblock opener restored)', () => {
    assert.ok(RENDERER.includes('}\n\n/**\n * Short "size · TYPE" hint'),
        'the pre-existing docblock opener is intact');
});
