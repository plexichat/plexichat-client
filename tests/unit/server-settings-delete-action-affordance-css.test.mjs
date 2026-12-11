/**
 * Server-settings Delete actions must read as destructive, not neutral.
 *
 * The Emoji row renders `<button class="icon-btn delete-emoji-btn">` beside a
 * neutral Copy button (server-settings-data.js) and the Sticker row renders a
 * bare `<button class="delete-emoji-btn">` (server-extras.js). Neither class
 * had a rule of its own in servers.css: both trash glyphs kept the ordinary
 * neutral ink, the bare sticker button had no hover state, and reset.css had
 * stripped it to a glyph-sized pointer target. This asserts the scoped
 * treatment: a 24x24 token-backed hit box (WCAG 2.5.8), themed danger-hover
 * ink for the destructive action (not --error, which fell below AA on this
 * button's own 12% error hover tint in nord -- the same failure
 * .icon-btn.danger was fixed for), an explicit hover tint and the shared
 * focus ring. The tint itself stays on --error.
 *
 * Scalar CSS-contract check: read source as text and assert the declarations
 * exist. No happy-dom DOM construction and no deep diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/servers.css', import.meta.url)),
    'utf8',
);
const EMOJI_JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url)),
    'utf8',
);
const STICKER_JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url)),
    'utf8',
);

/** Declaration block of every rule whose selector list contains `selector`. */
function ruleBodies(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const bodies = [];
    for (const match of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = match[1].split(',').map((part) => part.trim());
        if (selectors.includes(selector)) bodies.push(match[2]);
    }
    assert.ok(bodies.length, `expected a rule containing \`${selector}\` in servers.css`);
    return bodies.join('\n');
}

test('both settings rows really render the shared delete class', () => {
    assert.match(EMOJI_JS, /class="icon-btn delete-emoji-btn"/,
        'emoji Delete control keeps the shared class');
    assert.match(STICKER_JS, /deleteBtn\.className = 'delete-emoji-btn'/,
        'sticker Delete control keeps the shared class');
});

test('delete actions get a 24x24 token-backed hit box and danger ink', () => {
    const shared = ruleBodies('#server-emoji-list .delete-emoji-btn');
    assert.match(shared, /min-width:\s*var\(--space-6\)\s*;/,
        '24px minimum width (WCAG 2.5.8)');
    assert.match(shared, /min-height:\s*var\(--space-6\)\s*;/,
        '24px minimum height (WCAG 2.5.8)');
    assert.match(shared, /color:\s*var\(--danger-hover\)\s*;/,
        'destructive ink is the stronger danger-hover token, not neutral text');
    assert.doesNotMatch(shared, /color:\s*var\(--error\)\s*;/,
        '--error ink fell below AA on the 12% hover tint in nord');
});

test('the bare sticker control gets explicit button chrome', () => {
    const sticker = ruleBodies('#server-sticker-list .delete-emoji-btn');
    assert.match(sticker, /padding:\s*var\(--space-1\)\s*;/);
    assert.match(sticker, /background:\s*transparent\s*;/);
    assert.match(sticker, /border:\s*none\s*;/);
});

test('hover keeps the destructive ink and adds an error tint', () => {
    const hover = ruleBodies('#server-sticker-list .delete-emoji-btn:hover');
    assert.match(hover, /background:\s*color-mix\(in srgb, var\(--error\) 12%, transparent\)\s*;/,
        'hover is a visible error-tinted state');
    assert.match(hover, /color:\s*var\(--danger-hover\)\s*;/,
        'hover ink stays danger-hover (AA on the tint in every theme)');
    assert.doesNotMatch(hover, /color:\s*var\(--error\)\s*;/,
        'hover must not fall back to --error or the neutral .icon-btn:text-primary');
});

test('keyboard focus uses the shared focus ring', () => {
    const focus = ruleBodies('#server-emoji-list .delete-emoji-btn:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'the global outline is replaced at this specificity');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'token-backed focus ring');
});

test('the neutral Copy action is not swept into the destructive rules', () => {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/delete-emoji-btn/.test(match[1])) continue;
        assert.doesNotMatch(match[1], /copy-emoji-btn/,
            'Copy must keep its neutral treatment');
    }
});
