/**
 * Visual regression guard for the notifications fetch-error retry action.
 *
 * renderNotifications() (src/js/notifications.js) emits a `.notification-retry`
 * button in the retryable error row, but src/css/layout/header.css — home of
 * every other notification-dropdown rule — had no `.notification-retry` rule.
 * The action therefore carried no notification-specific treatment in the
 * narrow 360px dropdown. The scoped rule keeps it compact, centred and
 * non-shrinking using design tokens. Scalar / CSS-text assertions only — no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/layout/header.css'));
const variables = read('../../src/css/base/variables.css');
const notificationsJs = read('../../src/js/notifications.js');

function blocksFor(selector) {
    const out = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) out.push(m[2]);
    }
    return out;
}

test('renderer emits a retry action in the fetch-error row', () => {
    assert.match(notificationsJs, /class="btn btn-secondary notification-retry"/,
        'retry button must carry the notification-retry hook');
});

test('header.css has a scoped .notification-retry rule', () => {
    const b = blocksFor('.notification-retry');
    assert.equal(b.length, 1, 'exactly one dedicated retry rule');
    assert.match(b[0], /align-self:\s*center\s*;/, 'retry stays centred under the error copy');
    assert.match(b[0], /flex-shrink:\s*0\s*;/, 'retry cannot be squeezed in the narrow dropdown');
    assert.match(b[0], /min-width:\s*var\(--space-12\)\s*;/, 'compact width comes from a design token');
});

test('retry rule uses only design tokens (no hard-coded colours/sizes)', () => {
    const block = blocksFor('.notification-retry')[0];
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, 'no hard-coded colours');
    assert.doesNotMatch(block, /\b\d+px\b/, 'no magic pixel sizes');
});

test('referenced token exists in the design system', () => {
    assert.match(variables, /--space-12:/, 'token must be defined');
});
