import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { formatResultCount } from '../../src/js/suite/shared/search.js';
import { wireSearchAnnouncements } from '../../src/js/suite/shared/search-a11y.js';

test('formatResultCount handles singular, plural, zero and junk values', () => {
    assert.equal(formatResultCount(0), 'No results');
    assert.equal(formatResultCount(1), '1 result');
    assert.equal(formatResultCount(14), '14 results');
    assert.equal(formatResultCount(-3), 'No results');
    assert.equal(formatResultCount('abc'), 'No results');
});

test('global search debounces count announcements and Escape clears', async () => {
    const window = new Window();
    const input = window.document.createElement('input');
    window.document.body.appendChild(input);
    const announced = [];
    let count = 5;
    const wiring = wireSearchAnnouncements({
        input,
        getCount: () => count,
        announce: (message) => announced.push(message),
        debounceMs: 5,
    });

    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.deepEqual(announced, []);
    await new Promise((resolve) => { setTimeout(resolve, 25); });
    assert.deepEqual(announced, ['5 results']);

    count = 1;
    input.value = 'scribe';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((resolve) => { setTimeout(resolve, 25); });
    assert.deepEqual(announced, ['5 results', '1 result']);

    let forwarded = 0;
    input.addEventListener('input', () => { forwarded += 1; });
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(input.value, '');
    assert.equal(forwarded, 1);
    assert.equal(announced.at(-1), 'Search cleared');
    wiring.destroy();
});

test('Escape on an empty search does not announce or clear', () => {
    const window = new Window();
    const input = window.document.createElement('input');
    const announced = [];
    const wiring = wireSearchAnnouncements({ input, announce: (m) => announced.push(m) });
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.deepEqual(announced, []);
    wiring.destroy();
});
