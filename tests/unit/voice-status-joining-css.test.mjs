/**
 * Voice connection status row - scalar CSS-text assertions only.
 *
 * `voice/media.js` sets `statusEl.className = 'voice-status joining'` while a
 * join is in flight (media acquisition + server ack). user-panel.css styled
 * `.voice-status` (muted), `.connecting` (warning), `.connected` (success) and
 * `.disconnected/.failed` (error), but had NO rule for `.joining` anywhere in
 * the committed tree. The label therefore fell back to the muted idle colour
 * and an active, in-progress join looked like an inert status. This adds a
 * token-backed `.voice-status.joining` rule using the same in-progress amber
 * as `.connecting`. No other voice or composer surface is touched.
 * Scalar / attribute assertions only (no DOM, no deep diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);

/** Declaration body of a single-selector rule, ignoring comments. */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('renderer emits the joining status class (non-vacuity)', () => {
    assert.match(JS, /className\s*=\s*['"]voice-status joining['"]/,
        'media.js must emit the voice-status joining class');
});

test('joining status has a CSS rule', () => {
    assert.doesNotThrow(() => blockFor(CSS, '.voice-status.joining'),
        '.voice-status.joining must have a rule in layout/user-panel.css');
});

test('joining status uses the in-progress theme token only', () => {
    const rule = blockFor(CSS, '.voice-status.joining');
    assert.match(rule, /color:\s*var\(--warning\)\s*;/,
        'joining shares the connecting in-progress token');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
        'the joining rule must use theme tokens, not hard-coded colours');
});

test('already-styled connection states remain intact', () => {
    assert.match(blockFor(CSS, '.voice-status.connecting'), /var\(--warning\)/,
        'connecting fix preserved');
    assert.match(blockFor(CSS, '.voice-status.connected'), /var\(--success\)/,
        'connected fix preserved');
    assert.match(blockFor(CSS, '.voice-status.failed'), /var\(--error\)/,
        'failed fix preserved');
    assert.match(blockFor(CSS, '.voice-status'), /var\(--text-muted\)/,
        'base status fix preserved');
});
