/**
 * PlexiSum builder form-error states — distinct visual treatment.
 * Scalar CSS/JS text assertions only (no happy-dom DOM deep-diff).
 *
 * The Validation builder (panels-formatting.js) and the Filter builder
 * (panels-views.js) render a role="alert" error node that stays empty until a
 * rule/column is rejected. Neither selector had a rule in the committed
 * cascade, so the reason read as ordinary panel text with no error cue. A
 * single token-backed rule now gives both states error ink and a dashed cue.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/suite/plexisum.css'));
const variables = read('../../src/css/base/variables.css');
const valJs = read('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');
const filterJs = read('../../src/js/suite/apps/plexisum/workspace/panels-views.js');

/** Declaration body of an exact selector rule (comma groups supported). */
function blocksFor(selector) {
    const out = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim().replace(/\s+/g, ' '))) out.push(m[2]);
    }
    return out;
}

const VAL_SEL = '.plexisum-val-form-error:not(:empty)';
const FILTER_SEL = '.plexisum-filter-form-error:not(:empty)';

test('both builders expose an assertive empty error node', () => {
    assert.match(valJs, /<div class="plexisum-val-form-error" role="alert" aria-live="assertive"><\/div>/);
    assert.match(filterJs, /<div class="plexisum-filter-form-error" role="alert" aria-live="assertive"><\/div>/);
});

test('rejected input writes the reason into those neutral nodes', () => {
    assert.match(valJs, /formError\.textContent = issues\.join\(' '\);/);
    assert.match(valJs, /flagFieldError\(issueFieldId\(issues\[0\]\), VAL_ERROR_ID, issues\.join\(' '\)\);/);
    assert.match(filterJs, /flagFieldError\(columnInput\.id, FILTER_ERROR_ID, message\);/);
});

test('one shared rule covers both builder error states', () => {
    const val = blocksFor(VAL_SEL);
    const filter = blocksFor(FILTER_SEL);
    assert.equal(val.length, 1, 'validation error has one dedicated rule');
    assert.equal(filter.length, 1, 'filter error has one dedicated rule');
    assert.equal(val[0].replace(/\s+/g, ' '), filter[0].replace(/\s+/g, ' '), 'states share one treatment');
});

test('error state has themed ink, tint and a non-colour shape cue', () => {
    const body = blocksFor(VAL_SEL)[0];
    assert.match(body, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(body, /border:\s*1px dashed color-mix\(in srgb, var\(--error\) 45%, var\(--border\)\)\s*;/, 'dashed outline cue');
    assert.match(body, /background:\s*color-mix\(in srgb, var\(--error\) 6%, transparent\)\s*;/, 'token-backed tint');
    assert.match(body, /font-size:\s*var\(--text-xs\)\s*;/, 'token type size');
    assert.match(body, /border-radius:\s*var\(--radius-sm\)\s*;/, 'token radius');
});

test('settled no-error state stays free of the error box', () => {
    assert.ok(css.includes(VAL_SEL), 'validation rule gated on :not(:empty)');
    assert.ok(css.includes(FILTER_SEL), 'filter rule gated on :not(:empty)');
});

test('fix uses only theme tokens (no magic colours)', () => {
    assert.doesNotMatch(blocksFor(VAL_SEL)[0], /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
});

test('referenced tokens exist in the design system', () => {
    for (const t of ['--error', '--border', '--radius-sm', '--text-xs', '--leading-normal', '--space-2xs', '--space-xs', '--space-sm']) {
        assert.match(variables, new RegExp(`${t}:`), `${t} defined`);
    }
});
