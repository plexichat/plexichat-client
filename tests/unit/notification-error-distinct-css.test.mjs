/**
 * Notifications fetch-error state — distinct visual treatment, scalar assertions only.
 *
 * renderNotifications() (src/js/notifications.js) paints a failed fetch as
 * `.notification-empty notification-error` ("Could not load notifications." +
 * Retry) and the benign state as `.notification-empty` ("No notifications yet").
 * header.css gave `.notification-error` only flex-direction/gap, so the error
 * inherited `.notification-empty`'s muted ink and read like an ordinary empty
 * inbox. The dedicated rule now adds themed error ink and a dashed-outline
 * shape cue while keeping the shared centring and retry button. No happy-dom
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/layout/header.css'));
const variables = read('../../src/css/base/variables.css');
const notificationsJs = read('../../src/js/notifications.js');

/** All declaration bodies for an exact `selector { ... }` rule. */
function blocksFor(selector) {
    const out = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) out.push(m[2]);
    }
    return out;
}

test('renderer emits a distinct error state and a benign empty state', () => {
    assert.match(notificationsJs, /class="notification-empty notification-error" role="alert"/, 'error row emitted with alert role');
    assert.match(notificationsJs, /Could not load notifications/, 'error copy present');
    assert.match(notificationsJs, /class="btn btn-secondary notification-retry"/, 'retry action emitted');
    assert.match(notificationsJs, /class="notification-empty">No notifications yet/, 'benign empty state emitted');
});

test('empty state keeps its neutral centred styling', () => {
    const b = blocksFor('.notification-empty');
    assert.equal(b.length, 1, 'single empty rule');
    assert.match(b[0], /color:\s*var\(--text-muted\)\s*;/, 'empty ink stays muted');
    assert.doesNotMatch(b[0], /--error/, 'empty has no error ink');
});

test('error rule keeps the stacked retry layout', () => {
    const b = blocksFor('.notification-error');
    assert.equal(b.length, 1, 'single dedicated error rule');
    assert.match(b[0], /flex-direction:\s*column\s*;/, 'retry stacks under copy');
    assert.match(b[0], /gap:\s*var\(--space-md\)\s*;/, 'token spacing');
});

test('error rule has themed ink and a non-colour shape cue', () => {
    const b = blocksFor('.notification-error')[0];
    assert.match(b, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(b, /outline:\s*1px dashed\s+/, 'dashed outline is a shape cue');
    assert.match(b, /outline-offset:\s*-1px\s*;/, 'layout-neutral inset outline');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(blocksFor('.notification-error')[0], noHex, 'dedicated rule must use tokens');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--text-muted', '--space-md']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});
