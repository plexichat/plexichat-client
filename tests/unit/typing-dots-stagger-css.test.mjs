/**
 * The three typing-indicator dots must bounce in sequence, not in unison.
 *
 * `message-ui.js` emits three identical spans and `.typing-dots span` gives
 * every one of them the same `typingBounce 1.4s infinite ... both` animation.
 * With no per-dot offset the whole trio runs on one clock, so it pulses as a
 * single blinking blob instead of reading as a typing wave. The canonical
 * `.pcx-dots` group (utilities/animations.css) already staggers its second and
 * third dots; mirror those offsets on `.typing-dots`.
 *
 * Scalar CSS-contract checks only (read the stylesheets as text, no DOM diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const MESSAGES_CSS = fs.readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const ANIMATIONS_CSS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url), 'utf8');

/** Body of the balanced `{ ... }` block opened by an exact `selector {` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const match = re.exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule`);
    return match[1];
}

test('all three dots still share the single infinite bounce loop', () => {
    const spans = ruleBody(MESSAGES_CSS, '.typing-dots span');
    assert.match(
        spans,
        /animation:\s*typingBounce\s+1\.4s\s+infinite\s+ease-in-out\s+both\s*;/,
        'the base dot animation must stay the shared typingBounce loop',
    );
});

test('the second and third dots are offset into a wave', () => {
    assert.match(
        ruleBody(MESSAGES_CSS, '.typing-dots span:nth-child(2)'),
        /animation-delay:\s*0\.18s\s*;/,
        'the middle dot lags the first by 0.18s',
    );
    assert.match(
        ruleBody(MESSAGES_CSS, '.typing-dots span:nth-child(3)'),
        /animation-delay:\s*0\.36s\s*;/,
        'the last dot lags the first by 0.36s',
    );
});

test('the offsets mirror the canonical pcx dots group', () => {
    assert.match(
        ruleBody(ANIMATIONS_CSS, '.pcx-dots span:nth-child(2)'),
        /animation-delay:\s*0\.18s\s*;/,
    );
    assert.match(
        ruleBody(ANIMATIONS_CSS, '.pcx-dots span:nth-child(3)'),
        /animation-delay:\s*0\.36s\s*;/,
    );
});

test('offsets stay inside one loop and reduced motion still cancels the dots', () => {
    for (const delay of [0.18, 0.36]) {
        assert.ok(delay < 1.4, 'a delay longer than the loop would skip a whole wave');
    }
    const at = ANIMATIONS_CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'animations.css must carry a prefers-reduced-motion block');
    const open = ANIMATIONS_CSS.indexOf('{', at);
    let depth = 0, close = open;
    for (let i = open; i < ANIMATIONS_CSS.length; i += 1) {
        if (ANIMATIONS_CSS[i] === '{') depth += 1;
        else if (ANIMATIONS_CSS[i] === '}' && --depth === 0) { close = i; break; }
    }
    const guard = ANIMATIONS_CSS.slice(open + 1, close);
    assert.match(guard, /\.typing-dots span\s*[,{]/,
        'the reduced-motion guard must still match the delayed dots');
    assert.match(guard, /animation:\s*none\s*!important\s*;/,
        'the guard cancels the animation (and its delay) wholesale');
});
