// Preset resolution and the "Remind me" add action.
//
// dueAtForPreset() computes the client-supplied due instant: "tomorrow" is
// 09:00 in the user's local timezone (converted to a UTC ISO instant), the
// other presets are fixed offsets. addReminderFromMessage() must send the
// preset plus that instant, announce failures, and collapse repeat clicks
// while the POST is in flight. Scalar assertions only (instants, toasts,
// call counts), matching the bookmark add-feedback test style.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};

const { dueAtForPreset, isReminderDue, addReminderFromMessage } = await import(
    '../../src/js/features/reminders.js'
);

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('tomorrow resolves to next-day 09:00 local as a UTC instant', () => {
    const now = new Date(2026, 11, 5, 12, 30, 0);
    const expected = new Date(2026, 11, 6, 9, 0, 0, 0).toISOString();
    assert.equal(dueAtForPreset('tomorrow', now), expected);
});

test('one_hour and next_week are fixed offsets', () => {
    const now = new Date(2026, 11, 5, 12, 0, 0);
    assert.equal(
        dueAtForPreset('one_hour', now),
        new Date(now.getTime() + 3_600_000).toISOString(),
    );
    assert.equal(
        dueAtForPreset('next_week', now),
        new Date(now.getTime() + 7 * 24 * 3_600_000).toISOString(),
    );
});

test('unknown presets resolve to null and never post', async () => {
    assert.equal(dueAtForPreset('eventually', new Date()), null);
    let calls = 0;
    globalThis.PlexiAPI = {
        createReminder: async () => { calls += 1; return {}; },
    };
    await addReminderFromMessage({ id: 'm-unknown' }, 'eventually');
    assert.equal(calls, 0, 'an unknown preset must not issue a POST');
});

test('isReminderDue honours the server flag and the instants', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    assert.equal(isReminderDue({ due: true }, now), true);
    assert.equal(isReminderDue({ due_at: now - 1 }, now), true);
    assert.equal(isReminderDue({ due_at: now + 1000 }, now), false);
    assert.equal(isReminderDue({ due_at_iso: '2026-12-05T11:00:00Z' }, now), true);
    assert.equal(isReminderDue({ due_at_iso: '2026-12-06T09:00:00Z' }, now), false);
    assert.equal(isReminderDue({}, now), false);
    assert.equal(isReminderDue(null, now), false);
});

function install(createReminder, toasts) {
    globalThis.PlexiAPI = { createReminder };
    window.showToast = (message, kind) => {
        toasts.push({ message: String(message), kind: String(kind) });
    };
}

test('add sends preset plus a future ISO instant and confirms once', async () => {
    const toasts = [];
    const sent = [];
    install(async (messageId, due) => {
        sent.push({ messageId, due });
        return { reminder: {} };
    }, toasts);

    await addReminderFromMessage({ id: 'msg-1' }, 'tomorrow');

    assert.equal(sent.length, 1);
    assert.equal(sent[0].messageId, 'msg-1');
    assert.equal(sent[0].due.preset, 'tomorrow');
    const dueMs = Date.parse(sent[0].due.dueAt);
    assert.ok(Number.isFinite(dueMs), 'dueAt is an ISO instant');
    assert.ok(dueMs > Date.now(), 'dueAt is in the future');
    assert.equal(toasts.filter((t) => t.kind === 'success').length, 1);
});

test('a refused add announces an error and clears the busy state', async () => {
    const toasts = [];
    install(async () => { throw new Error('network down'); }, toasts);
    const btn = {
        disabled: false,
        attrs: Object.create(null),
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        getAttribute(name) { return this.attrs[name] ?? null; },
    };

    await addReminderFromMessage({ id: 'msg-2' }, 'one_hour', btn);

    const errors = toasts.filter((t) => t.kind === 'error');
    assert.equal(errors.length, 1, 'a refused add must be announced');
    assert.match(errors[0].message, /failed to set reminder/i);
    assert.equal(btn.disabled, false, 'control re-enabled after the failure');
    assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared');
});

test('a second add while the POST is in flight is ignored', async () => {
    const toasts = [];
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    install(async () => { calls += 1; await gate; return {}; }, toasts);

    const first = addReminderFromMessage({ id: 'msg-3' }, 'next_week');
    await settle();
    const second = addReminderFromMessage({ id: 'msg-3' }, 'next_week');
    await settle();
    assert.equal(calls, 1, 'duplicate activation did not issue a second POST');

    release({});
    await Promise.all([first, second]);
    assert.equal(toasts.filter((t) => t.kind === 'success').length, 1, 'success confirmed once');
});
