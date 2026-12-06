import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createStatusChip, STATUS_LABELS } = await import('../../src/js/ui/status-chip.js');

test('defaults to the Saved tone with a polite live region', () => {
    const chip = createStatusChip();
    assert.equal(chip.getStatus(), 'saved');
    assert.ok(chip.classList.contains('pcx-status-chip--saved'));
    assert.equal(chip.querySelector('.pcx-status-chip-label').textContent, 'Saved');
    assert.equal(chip.getAttribute('role'), 'status');
    assert.equal(chip.getAttribute('aria-live'), 'polite');
    assert.equal(chip.querySelector('.pcx-status-chip-dot').getAttribute('aria-hidden'), 'true');
});

test('all four tones have labels and matching classes', () => {
    for (const [status, label] of Object.entries(STATUS_LABELS)) {
        const chip = createStatusChip({ status });
        assert.equal(chip.getStatus(), status);
        assert.ok(chip.classList.contains(`pcx-status-chip--${status}`));
        assert.equal(chip.querySelector('.pcx-status-chip-label').textContent, label);
    }
});

test('update changes tone and announces a custom label', () => {
    const chip = createStatusChip({ status: 'saved' });
    chip.update('sync-failed', 'Could not sync');
    assert.equal(chip.getStatus(), 'sync-failed');
    assert.ok(chip.classList.contains('pcx-status-chip--sync-failed'));
    assert.equal(chip.querySelector('.pcx-status-chip-label').textContent, 'Could not sync');
});

test('unknown statuses fall back to Saved, and label overrides work', () => {
    const chip = createStatusChip({ status: 'bogus', label: 'Idle' });
    assert.equal(chip.getStatus(), 'saved');
    assert.equal(chip.querySelector('.pcx-status-chip-label').textContent, 'Idle');
    chip.update('offline');
    assert.equal(chip.querySelector('.pcx-status-chip-label').textContent, 'Offline');
});

test('assertive politeness can be requested for critical statuses', () => {
    const chip = createStatusChip({ status: 'sync-failed', ariaLive: 'assertive' });
    assert.equal(chip.getAttribute('aria-live'), 'assertive');
});
