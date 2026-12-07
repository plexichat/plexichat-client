/**
 * AutoMod audit trigger — native button, not a placeholder link.
 *
 * `renderTombstoneHTML()` emitted the "View audit log" audit-modal trigger as
 * `<a href="#">`: announced as a link, carrying a dead navigation target, and
 * able to jump/scroll the page. Its click handler in messages.js only calls
 * `window.showAutoModAuditModal()`, so it is a button by behavior, and sibling
 * message controls are `<button type="button">`. The control is converted while
 * keeping the `.automod-audit-link` class, `data-violation-id` hook, label,
 * CSS and click path.
 *
 * Source / attribute-level assertions only — no happy-dom DOM construction or
 * deep-diff (see scripts/run-node-test.mjs for why those are unsafe here).
 *
 * Run with: node scripts/run-node-test.mjs tests/unit/automod-audit-trigger-is-button.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const renderer = readFileSync(join(ROOT, 'src/js/modules/messages/message-renderer.js'), 'utf8');
const messages = readFileSync(join(ROOT, 'src/js/messages.js'), 'utf8');
const css = readFileSync(join(ROOT, 'src/css/features/messages.css'), 'utf8');

function auditTriggerHtml() {
    const match = /auditLink\s*=\s*`([^`]*automod-audit-link[^`]*)`/.exec(renderer);
    assert.ok(match, 'audit trigger template not found in message-renderer.js');
    return match[1];
}

test('audit trigger is a native button with no placeholder href', () => {
    const html = auditTriggerHtml();
    const tag = /^<\s*([a-z][a-z0-9]*)\b/i.exec(html.trim());
    assert.ok(tag, `could not read trigger tag from: ${html}`);
    assert.equal(tag[1].toLowerCase(), 'button', 'audit trigger must be a <button>');
    assert.match(html, /\btype\s*=\s*["']button["']/, 'type="button" avoids form submission');
    assert.doesNotMatch(html, /\bhref\s*=/, 'audit trigger must not carry a placeholder href');
    assert.doesNotMatch(html, /<\s*a\b/i, 'audit trigger must not be an anchor');
});

test('audit trigger keeps its class, violation hook and visible label', () => {
    const html = auditTriggerHtml();
    assert.match(html, /\bclass\s*=\s*["']automod-audit-link["']/, 'styling class preserved');
    assert.ok(html.includes('data-violation-id='), 'data-violation-id hook preserved');
    assert.ok(html.includes('${escapeAttribute(String(violationId))}'), 'escaped violation id binding preserved');
    assert.match(html, />\s*View audit log\s*</, 'visible label preserved');
});

test('click path still opens the audit modal through the preserved hook', () => {
    assert.match(messages, /querySelectorAll\(\s*["']\.automod-audit-link["']\s*\)/, 'binding still targets .automod-audit-link');
    assert.match(messages, /link\.dataset\.violationId/, 'violation id still read from data-violation-id');
    assert.match(messages, /showAutoModAuditModal\s*\(\s*violationId\s*\)/, 'modal opener still called');
});

test('button appearance still matches the former link', () => {
    const at = css.indexOf('.automod-audit-link {');
    assert.notEqual(at, -1, '.automod-audit-link rule missing');
    const open = css.indexOf('{', at);
    const close = css.indexOf('}', open);
    const rule = css.slice(open + 1, close);
    assert.match(rule, /text-decoration:\s*underline\s*;/, 'link-like underline preserved');
    assert.match(rule, /color:\s*var\(--accent-ink\)\s*;/, 'accent ink preserved (link-ink token, deepened for AA)');
    assert.match(rule, /padding:\s*0\s*;/, 'button UA padding neutralized to keep link appearance');
});

test('non-vacuity: sibling message controls are native buttons', () => {
    assert.match(renderer, /<button\s+type="button"\s+class="reaction/, 'sibling reaction chips are native buttons');
    assert.match(renderer, /<button\s+type="button"\s+class="message-reply-ref/, 'sibling reply-ref controls are native buttons');
});
