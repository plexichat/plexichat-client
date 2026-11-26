/**
 * Scheduled Messages status label / row layout - scalar CSS-text assertions
 * only (no happy-dom, no DOM deep-diff).
 *
 * showScheduledMessagesModal() (src/js/features/scheduled.js) uses the same
 * `.feature-list*` row template as the bookmarks panel, but under
 * #scheduled-messages-list. All base rules live under #bookmarks-list, so the
 * scheduled rows had no surface, alignment or icon box. Worse, the
 * non-cancellable status label (`.feature-item-status`: Sent / Failed /
 * Cancelled) had no CSS rule anywhere in the committed tree and rendered as
 * bare inline text glued to the timestamp. bookmarks.css now gives the
 * scheduled list a token-backed row layout and a small status pill.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/bookmarks.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/features/scheduled.js', import.meta.url),
    'utf8',
);

/** Declaration body of one exact-selector rule, ignoring comments. */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('scheduled status label has a scoped, token-backed rule', () => {
    const b = blockFor(CSS, '#scheduled-messages-list .feature-item-status');
    assert.match(b, /background:\s*var\(--bg-tertiary\)/);
    assert.match(b, /color:\s*var\(--text-secondary\)/);
    assert.match(b, /border:\s*1px solid var\(--border\)/);
    assert.match(b, /border-radius:\s*var\(--radius-sm\)/);
    assert.match(b, /font-size:\s*var\(--text-2xs\)/);
    assert.match(b, /padding:\s*2px var\(--space-2\)/);
    assert.match(b, /margin-left:\s*auto/);
    assert.match(b, /flex-shrink:\s*0/);
});

test('status pill carries no literal colour values', () => {
    const b = blockFor(CSS, '#scheduled-messages-list .feature-item-status');
    assert.doesNotMatch(b, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(b, /\brgba?\(/);
});

test('scheduled rows get a token-backed surface and icon box', () => {
    const row = blockFor(CSS, '#scheduled-messages-list .feature-list-item');
    assert.match(row, /display:\s*flex/);
    assert.match(row, /align-items:\s*flex-start/);
    assert.match(row, /gap:\s*var\(--space-3\)/);
    assert.match(row, /background:\s*var\(--bg-secondary\)/);
    assert.match(row, /border:\s*1px solid var\(--border\)/);
    assert.match(row, /padding:\s*var\(--space-3\) var\(--space-4\)/);

    const icon = blockFor(CSS, '#scheduled-messages-list .feature-item-icon');
    assert.match(icon, /background:\s*var\(--accent\)/);
    assert.match(icon, /color:\s*var\(--color-primary-contrast\)/);

    const content = blockFor(CSS, '#scheduled-messages-list .feature-item-content');
    assert.match(content, /flex:\s*1/);
    assert.match(content, /min-width:\s*0/);

    const title = blockFor(CSS, '#scheduled-messages-list .feature-item-title');
    assert.match(title, /overflow-wrap:\s*anywhere/);

    const meta = blockFor(CSS, '#scheduled-messages-list .feature-item-meta');
    assert.match(meta, /color:\s*var\(--text-muted\)/);
});

test('bookmark rules remain scoped to their own list', () => {
    assert.match(CSS, /#bookmarks-list \.feature-list-item/);
    assert.doesNotMatch(
        CSS,
        /(^|\n)\.feature-item-status\s*\{/,
        'the status label must be scoped, not a global rule',
    );
});

test('scheduled JS still emits the status label for non-pending rows', () => {
    assert.match(JS, /status === 'pending'/);
    assert.match(JS, /class=\"feature-item-status\"/);
    assert.match(JS, /scheduledStatusLabel\(status\)/);
});
