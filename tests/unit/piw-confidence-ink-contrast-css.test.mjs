/**
 * PlexiSum import-wizard confidence badge -- scalar CSS/source assertions only.
 *
 * workspace/io.js emits `<span class="piw-confidence">N% detected</span>` as a
 * small, de-emphasised caption under each inferred column type. The committed
 * rule read `color: var(--text-tertiary, #888)`: no theme declares
 * --text-tertiary, so the bare #888 fallback always won -- ~3.5:1 on the light
 * theme's white surfaces (below AA for 12px text) and fixed rather than themed.
 * Bind the caption to --text-muted instead: it is the design system's
 * de-emphasis ink and clears AA in every shipped theme, so the caption stays
 * secondary while remaining readable everywhere.
 *
 * No DOM construction, no happy-dom deep diff -- plain string assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url), 'utf8');
const IO = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/io.js', import.meta.url), 'utf8');
const VARS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule`);
    return m[2];
}

test('import wizard actually emits the confidence badge (non-vacuity)', () => {
    assert.match(IO, /className\s*=\s*'piw-confidence'/,
        'workspace/io.js must emit .piw-confidence for this rule to matter');
});

test('confidence caption uses themed muted ink, not a bare grey fallback', () => {
    const body = ruleBody('.piw-confidence');
    assert.match(body, /color:\s*var\(--text-muted\)\s*;/,
        'de-emphasised caption must use the themed muted ink token');
    assert.doesNotMatch(body, /#888|--text-tertiary/i,
        'no fixed grey or undeclared token may decide the caption colour');
});

test('muted ink is a declared design-system token across themes', () => {
    assert.match(VARS, /--text-muted\s*:/,
        '--text-muted must be a real themed token, not an invented fallback');
});

test('caption stays visually de-emphasised; geometry untouched', () => {
    const body = ruleBody('.piw-confidence');
    assert.match(body, /font-size:\s*0\.75rem\s*;/,
        'caption keeps its smaller-than-body type size');
});
