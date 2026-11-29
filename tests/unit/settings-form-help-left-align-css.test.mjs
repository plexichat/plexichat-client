/**
 * Settings field-help alignment guard.
 *
 * `.form-help` is a right-aligned flex row built for the sign-in card's
 * "Forgot password?" link. The Applications and Bot Token settings cards
 * reuse the same class for plain descriptive sentences, so without a
 * settings-scoped override those sentences were pinned to the right edge of
 * the card while the labels they describe stayed on the left.
 *
 * String/scalar assertions only — no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const inputs = read('../../src/css/components/inputs.css');
const settings = read('../../src/css/features/settings.css');
const html = read('../../src/settings.html');

/** Declaration block for an exact selector, with comments stripped. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the shared form-help stays a right-aligned flex row for the sign-in link', () => {
    const base = blockFor(inputs, '.form-help');
    assert.match(base, /display:\s*flex\s*;/, 'base form-help row must stay flex');
    assert.match(base, /justify-content:\s*flex-end\s*;/,
        'the sign-in forgot-password link still needs the right-aligned base rule');
});

test('settings cards really use form-help for descriptive text', () => {
    const start = html.indexOf('id="applications-section"');
    assert.notEqual(start, -1, 'applications settings section missing');
    const end = html.indexOf('</section>', start);
    assert.ok(end > start, 'applications section is not closed');
    const section = html.slice(start, end);
    assert.match(section, /<p class="form-help"(?:\s[^>]*)?>The name of your application/,
        'application-name guidance uses form-help');
    assert.match(section, /<p class="form-help" style="margin-top:8px;">Keep your token secret/,
        'bot-token guidance uses form-help');
});

test('settings cards left-align their help text without touching the login rule', () => {
    const override = blockFor(settings, '.settings-card .form-help');
    assert.match(override, /justify-content:\s*flex-start\s*;/,
        'settings help must read from the same left edge as its field label');
    assert.doesNotMatch(override, /justify-content:\s*flex-end\s*;/,
        'settings override must not keep the right alignment');
    assert.doesNotMatch(override, /display:\s*/,
        'keep the shared flex layout; only change the packing');
});

test('the override is scoped to settings cards, not global', () => {
    assert.match(settings, /\.settings-card \.form-help\s*\{/,
        'the fix must be scoped to settings cards');
    const base = blockFor(inputs, '.form-help');
    assert.doesNotMatch(base, /justify-content:\s*flex-start\s*;/,
        'the shared login rule must not be changed');
});
