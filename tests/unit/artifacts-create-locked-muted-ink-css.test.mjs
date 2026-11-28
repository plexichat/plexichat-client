/**
 * Artifacts create-menu "Unavailable" caption -- scalar CSS/source assertions only.
 *
 * src/js/artifacts.js emits `<span class="artifacts-create-locked">Unavailable</span>`
 * as a small (--text-2xs, 11px) de-emphasised caption on a disabled create-menu
 * item. The committed rule painted it with `color: var(--text-muted, #8a8a99)`:
 * a fixed grey literal that does not track the active theme. --text-muted is the
 * design system's declared de-emphasis ink and resolves to the same muted tone
 * in every shipped theme, so binding the caption to it preserves both the
 * de-emphasis and the appearance while making the ink theme-aware.
 *
 * No DOM construction, no happy-dom deep diff -- plain string assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url), 'utf8');
const JS = fs.readFileSync(
    new URL('../../src/js/artifacts.js', import.meta.url), 'utf8');
const VARS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule`);
    return m[2];
}

test('create menu actually emits the locked caption (non-vacuity)', () => {
    assert.match(JS, /class="artifacts-create-locked"/,
        'artifacts.js must emit .artifacts-create-locked for this rule to matter');
});

test('locked caption uses themed muted ink, not a fixed grey fallback', () => {
    const body = ruleBody('.artifacts-create-locked');
    assert.match(body, /color:\s*var\(--text-muted\)\s*;/,
        'de-emphasised caption must use the themed muted ink token');
    assert.doesNotMatch(body, /#8a8a99|--text-muted\s*,/i,
        'no fixed grey literal/fallback may decide the caption colour');
});

test('muted ink is a declared design-system token across themes', () => {
    assert.match(VARS, /--text-muted\s*:/,
        '--text-muted must be a real themed token, not an invented fallback');
});

test('caption stays visually de-emphasised; geometry untouched', () => {
    const body = ruleBody('.artifacts-create-locked');
    assert.match(body, /font-size:\s*var\(--text-2xs\)\s*;/,
        'caption keeps its smaller-than-body de-emphasised type size');
});
