/**
 * Copy-feedback regression for the shared toast live region.
 *
 * Every client copy button (invite link / message link / URL / ID / code)
 * reports its outcome through `copyToClipboard` -> `window.showToast`, which is
 * the `ui/toast.js` helper loaded by `entry-main.js`. Repeated copies produce
 * an identical success message. A live region only speaks when its text
 * changes, so the duplicate collapse used to make a second "Copied!" a silent
 * no-op for screen readers. Assertions stay scalar/attribute-only: no DOM
 * deep-diff.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/ui/toast.js');

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.tick(20000);
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function liveToasts() {
    const container = document.getElementById('toast-container');
    return container ? Array.from(container.querySelectorAll('.toast')) : [];
}

test('a repeated copy success re-announces politely instead of silently no-op', () => {
    showToast('Invite link copied!', 'success');
    const toast = liveToasts()[0];
    assert.equal(toast.getAttribute('role'), 'status', 'success is a status live region');
    assert.equal(toast.getAttribute('aria-live'), 'polite', 'success is announced politely');

    const before = toast.textContent;
    showToast('Invite link copied!', 'success');
    const after = liveToasts()[0].textContent;

    assert.equal(liveToasts().length, 1, 'no duplicate node is stacked');
    assert.notEqual(after, before, 'the live region text mutates so AT re-announces');
    assert.ok(after.startsWith('Invite link copied!'), 'the copy text is preserved');
    assert.equal(liveToasts()[0].getAttribute('aria-live'), 'polite', 'still a polite region');
});

test('a third identical copy re-announces again', () => {
    showToast('Copied', 'success');
    const first = liveToasts()[0].textContent;
    showToast('Copied', 'success');
    const second = liveToasts()[0].textContent;
    showToast('Copied', 'success');
    const third = liveToasts()[0].textContent;

    assert.equal(liveToasts().length, 1);
    assert.notEqual(second, first, 'the second copy changes the region');
    assert.notEqual(third, second, 'the third copy changes the region again');
    assert.equal(third, first, 'the flip returns to the base announcement');
});

test('identical error feedback stays deduped so asserts do not storm', () => {
    showToast('Failed to copy to clipboard', 'error');
    const toast = liveToasts()[0];
    assert.equal(toast.getAttribute('aria-live'), 'assertive');
    const before = toast.textContent;

    showToast('Failed to copy to clipboard', 'error');

    assert.equal(liveToasts().length, 1);
    assert.equal(liveToasts()[0].textContent, before, 'no assertive re-announcement storm');
});
