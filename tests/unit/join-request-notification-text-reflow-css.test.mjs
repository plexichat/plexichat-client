/**
 * Join-request notification text wrapper needs its own shrinkable flex rule.
 *
 * `showJoinRequestNotification` (js/join.js) builds a fixed-position toast:
 *   <div class="Join-request-notification">
 *     <div class="notification-content">
 *       <div class="notification-icon">...</div>
 *       <div class="notification-text"><h4>Join Request</h4>
 *         <p>${remote_instance_id} wants to establish a Join</p></div>
 *       <div class="notification-actions">Approve / Deny</div>
 *
 * `.notification-content` is a flex row, but `.notification-text` had no rule
 * of its own -- only `.notification-text h4` / `p` exist. As a flex item it
 * kept `min-width: auto`, so its min-content width is the full, unbroken
 * federated instance id/URL. A long id refuses to shrink and pushes the
 * Approve/Deny actions off the toast. Give the wrapper `flex: 1; min-width: 0`
 * and the instance-id line the standard ellipsis pattern, matching the
 * `.Join-info` guard used by the active-Join row.
 *
 * Scalar CSS/text assertions only (no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const JOIN_CSS = fs.readFileSync(
    new URL('../../src/css/join.css', import.meta.url), 'utf8');
const JOIN_JS = fs.readFileSync(
    new URL('../../src/js/join.js', import.meta.url), 'utf8');

/** Body of the balanced `{ ... }` block opened by an exact `selector {` rule. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const match = re.exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule`);
    return match[1];
}

test('the join-request toast emits the notification-text wrapper with a live instance id', () => {
    assert.match(JOIN_JS, /className\s*=\s*['"]notification-text['"]/,
        'join.js must emit the .notification-text wrapper');
    assert.match(JOIN_JS, /remote_instance_id/,
        'the toast interpolates the unbroken federated instance id');
});

test('the notification text wrapper is a shrinkable flex child', () => {
    const block = ruleBody(JOIN_CSS, '.Join-request-notification .notification-text');
    assert.match(block, /flex:\s*1\b/, 'the text child must absorb the row');
    assert.match(block, /min-width:\s*0\b/,
        'min-width:0 lets it shrink below its nowrap min-content width');
});

test('the instance id line clips with an ellipsis', () => {
    const p = ruleBody(JOIN_CSS, '.Join-request-notification .notification-text p');
    assert.match(p, /white-space:\s*nowrap\b/, 'instance id must not wrap');
    assert.match(p, /overflow:\s*hidden\b/, 'instance id must clip');
    assert.match(p, /text-overflow:\s*ellipsis\b/, 'clipped id must ellipsize');
});

test('the toast flex row and static heading layout survive', () => {
    const row = ruleBody(JOIN_CSS, '.Join-request-notification .notification-content');
    assert.match(row, /display:\s*flex\b/);
    const h4 = ruleBody(JOIN_CSS, '.Join-request-notification .notification-text h4');
    assert.match(h4, /margin:\s*0 0 4px\b/);
    const actions = ruleBody(JOIN_CSS, '.Join-request-notification .notification-actions');
    assert.match(actions, /display:\s*flex\b/);
});
