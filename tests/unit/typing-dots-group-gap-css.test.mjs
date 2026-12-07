/**
 * The typing-indicator dot group needs its own flex/gap rule.
 *
 * `message-ui.js` emits `<div class="typing-dots"><span>...</span>x3</div>`.
 * Only `.typing-dots span` is styled in messages.css: the wrapper div itself
 * has no rule, so the three inline-block spans (no whitespace between them in
 * the emitted markup) sit flush against each other as one continuous 12px bar.
 * The canonical dots group (`.pcx-dots`) instead declares `display: inline-flex`
 * and `gap: 4px`, keeping its dots visibly separate. Give `.typing-dots` the
 * same separated flex row with the theme spacing token; leave the span
 * geometry, animation and reduced-motion guard untouched.
 *
 * Scalar CSS/text assertions only (no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const MESSAGES_CSS = fs.readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const VARIABLES_CSS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const ANIMATIONS_CSS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url), 'utf8');
const MESSAGE_UI_JS = fs.readFileSync(
    new URL('../../src/js/modules/messages/message-ui.js', import.meta.url), 'utf8');

/** Body of the balanced `{ ... }` block opened by an exact `selector {` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const match = re.exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule`);
    return match[1];
}

test('the typing renderer emits the three-dot wrapper', () => {
    assert.match(
        MESSAGE_UI_JS,
        /class="typing-dots"><span><\/span><span><\/span><span><\/span><\/div>/,
        'the typing renderer must emit the .typing-dots wrapper with three spans',
    );
});

test('the dot wrapper is a flex row separated by the theme spacing token', () => {
    const group = ruleBody(MESSAGES_CSS, '.typing-dots');
    assert.match(group, /display:\s*inline-flex\s*;/, 'dots must lay out as an inline-flex row');
    assert.match(group, /align-items:\s*center\s*;/, 'dots stay vertically centred');
    assert.match(group, /gap:\s*var\(--space-1\)\s*;/, 'gap uses the 4px theme spacing token');
});

test('the gap token matches the canonical dots group', () => {
    assert.match(VARIABLES_CSS, /--space-1:\s*4px\s*;/, '--space-1 must resolve to 4px');
    const pcxDots = ruleBody(ANIMATIONS_CSS, '.pcx-dots');
    assert.match(pcxDots, /gap:\s*4px\s*;/, 'the canonical .pcx-dots group uses a 4px gap');
});

test('the span geometry, animation and reduced-motion guard survive', () => {
    const spans = ruleBody(MESSAGES_CSS, '.typing-dots span');
    assert.match(spans, /width:\s*4px\s*;/);
    assert.match(spans, /height:\s*4px\s*;/);
    assert.match(spans, /animation:\s*typingBounce[^;]*infinite[^;]*both\s*;/);

    const at = ANIMATIONS_CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'animations.css must carry a prefers-reduced-motion block');
    const open = ANIMATIONS_CSS.indexOf('{', at);
    let depth = 0, close = open;
    for (let i = open; i < ANIMATIONS_CSS.length; i += 1) {
        if (ANIMATIONS_CSS[i] === '{') depth += 1;
        else if (ANIMATIONS_CSS[i] === '}' && --depth === 0) { close = i; break; }
    }
    const guard = ANIMATIONS_CSS.slice(open + 1, close);
    assert.match(guard, /\.typing-dots span\s*[,{]/, 'reduced-motion guard still covers the dots');
});
