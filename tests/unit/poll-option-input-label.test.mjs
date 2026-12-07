/**
 * A11y regression (WCAG 4.1.2): the Create Poll modal builds its option
 * inputs at runtime. Their only visible hint was a placeholder
 * ("Option 1", ...), which is not an accessible name. Each input must now
 * expose a programmatic name via aria-label.
 *
 * Scalar/source-attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const RESET = readFileSync(new URL('../../src/js/app/composer-poll.js', import.meta.url), 'utf8');
const INIT = readFileSync(new URL('../../src/js/app/init.js', import.meta.url), 'utf8');

/** Source window around a unique marker so assertions stay local. */
function around(src, marker, after = 320) {
    const idx = src.indexOf(marker);
    assert.notEqual(idx, -1, `expected marker in source: ${marker}`);
    return src.slice(idx, idx + marker.length + after);
}

test('resetPollComposerDefaults names both starter poll option inputs', () => {
    const w = around(RESET, 'poll-option-input');
    assert.ok(w.includes('input.placeholder = `Option ${i + 1}`;'),
        'the placeholder hint is preserved');
    assert.ok(w.includes('input.setAttribute("aria-label", `Poll option ${i + 1}`);'),
        'each starter option input has a programmatic name, not just a placeholder');
});

test('addPollOptionRow names newly added poll option inputs', () => {
    const w = around(INIT, 'input.maxLength = 120;');
    assert.ok(w.includes('input.placeholder = `Option ${currentCount + 1}`;'),
        'the placeholder hint is preserved');
    assert.ok(w.includes('input.setAttribute("aria-label", `Poll option ${currentCount + 1}`);'),
        'a newly added option input has a programmatic name');
});

test('renumbered empty poll options keep the accessible name in sync', () => {
    const w = around(INIT, 'inputEl.placeholder', 260);
    assert.ok(w.includes('inputEl.placeholder = `Option ${idx + 1}`;'),
        'the placeholder hint is renumbered');
    assert.ok(w.includes('inputEl.setAttribute("aria-label", `Poll option ${idx + 1}`);'),
        'the aria-label is renumbered with the placeholder');
});
