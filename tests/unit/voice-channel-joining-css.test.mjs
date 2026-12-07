/**
 * Sidebar voice-channel joining state - scalar CSS-text assertions only.
 *
 * `_updateVoiceUI()` (src/js/voice/media.js) toggles `.joining` on the matching
 * `.channel-item.voice-channel` while a join is in flight (ICE config fetch +
 * microphone prompt). layout/user-panel.css styles the panel's
 * `.voice-status.joining`, but NO rule for the sidebar row existed anywhere in
 * the committed tree, so the row kept its idle 0.75 opacity and gave no
 * in-progress feedback. Add a token-backed amber cue in sidebar.css. No DOM,
 * no deep diff - scalar/attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in sidebar.css`);
    let depth = 0;
    for (let i = at + selector.length + 1; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(at + selector.length + 2, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('renderer emits the joining class on voice channel rows (non-vacuity)', () => {
    assert.match(js, /classList\.toggle\(['"]joining['"]/,
        'media.js must toggle the joining class on voice channel rows');
});

test('voice channel joining row has a CSS rule', () => {
    assert.doesNotThrow(() => ruleFor(css, '.channel-item.voice-channel.joining'),
        '.channel-item.voice-channel.joining must have a rule in sidebar.css');
});

test('joining row uses the in-progress theme token only', () => {
    const block = ruleFor(css, '.channel-item.voice-channel.joining');
    assert.match(block, /color:\s*var\(--warning\)\s*;/,
        'joining shares the in-progress amber token with the status row');
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
        'the joining rule must use theme tokens, not hard-coded colours');
});

test('idle and connected voice channel states remain intact', () => {
    assert.match(ruleFor(css, '.channel-item.voice-channel'), /opacity:\s*0\.75\s*;/,
        'idle voice channel fix preserved');
    assert.match(ruleFor(css, '.channel-item.voice-channel.connected'), /var\(--success\)/,
        'connected voice channel fix preserved');
});
