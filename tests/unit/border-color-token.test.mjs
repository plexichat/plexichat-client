/**
 * Guards the --border-color design token.
 *
 * Several app JS paths reference `var(--border-color)` with NO fallback: the
 * websocket error separator, the report-content image-preview border, and the
 * injected slash-command-menu CSS. The token was never defined in the
 * committed design system, so all those borders collapsed to nothing. Define
 * it as an alias of the existing theme-aware --border token (which is
 * redefined per theme), so it resolves to the visible border in every theme.
 *
 * Scalar/attribute assertions only: JS/CSS are read as text, no DOM is built
 * and no parsed style objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const composer = readFileSync(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url),
    'utf8',
);
const websocket = readFileSync(
    new URL('../../src/js/websocket.js', import.meta.url),
    'utf8',
);
const messageUi = readFileSync(
    new URL('../../src/js/modules/messages/message-ui.js', import.meta.url),
    'utf8',
);

test('--border-color is defined as an alias of the existing --border token', () => {
    assert.match(tokens, /--border-color:\s*var\(--border\)\s*;/);
    assert.doesNotMatch(tokens, /--border-color:\s*(rgb|oklch|#)/);
});

test('app JS consumes var(--border-color) with no fallback', () => {
    assert.equal(composer.includes('1px solid var(--border-color)'), true,
        'slash-command-menu injected CSS no longer consumes the token');
    assert.equal(websocket.includes('border-top: 1px solid var(--border-color)'), true,
        'websocket error separator no longer consumes the token');
    assert.equal(messageUi.includes('border: 1px solid var(--border-color)'), true,
        'report image-preview border no longer consumes the token');
});
