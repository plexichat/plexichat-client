/**
 * Settings data-export list load-error — distinct visual treatment.
 * Scalar CSS/JS text assertions only (no happy-dom DOM deep-diff).
 *
 * refreshList() (src/js/settings/account/data-export.js) painted a failed
 * getDataExports() request into #data-export-rate-limit-info -- the same node
 * that carries the benign rate-limit guidance -- with no class of its own, so
 * the failure read exactly like ordinary copy. Both failure branches now tag
 * it with `.data-export-load-error` and a token-backed rule gives it error ink
 * plus a dashed non-colour cue.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/settings/account/data-export.js');
const css = strip(read('../../src/css/features/settings.css'));
const variables = read('../../src/css/base/variables.css');

/** Declaration bodies of an exact `selector { ... }` rule. */
function blocksFor(selector) {
    const out = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) out.push(m[2]);
    }
    return out;
}

const SELECTOR = '#data-export-rate-limit-info.data-export-load-error';

test('both failure branches tag the neutral hint node (non-vacuity)', () => {
    const adds = js.match(/hint\.classList\.add\('data-export-load-error'\)/g) || [];
    assert.equal(adds.length, 2, 'API-refusal and throw branches both tag the node');
    assert.match(js, /hint\.textContent = result\.error\.message \|\| 'Failed to load exports\.';/);
    assert.match(js, /hint\.textContent = 'Failed to load exports\.';/);
});

test('benign guidance path clears the error tag', () => {
    assert.match(js, /hint\?\.classList\.remove\('data-export-load-error'\)/, 'refetch start resets the tag');
    assert.match(
        js,
        /function updateRateLimitHint\(requests\) \{\s*if \(!hint\) return;\s*hint\.classList\.remove\('data-export-load-error'\)/,
        'successful reload restores the neutral hint',
    );
});

test('loading and empty states keep their neutral hint styling', () => {
    assert.match(js, /list\.innerHTML = `<div class="data-export-hint">\$\{renderMenuLoading\('Loading your exports\.\.\.'\)\}<\/div>`;/);
    assert.match(js, /empty\.className = 'data-export-hint';/, 'honest empty state untouched');
});

test('load error has its own token-backed rule', () => {
    const blocks = blocksFor(SELECTOR);
    assert.equal(blocks.length, 1, 'one dedicated rule');
    const body = blocks[0];
    assert.match(body, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(body, /border:\s*1px dashed color-mix\(in srgb, var\(--error\) 45%, var\(--border\)\)\s*;/, 'non-colour shape cue');
    assert.match(body, /background:\s*color-mix\(in srgb, var\(--error\) 6%, transparent\)\s*;/, 'token-backed tint');
    assert.match(body, /font-size:\s*var\(--text-sm\)\s*;/, 'token type size');
});

test('fix uses only theme tokens (no magic colours)', () => {
    assert.doesNotMatch(blocksFor(SELECTOR)[0], /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
});

test('referenced tokens exist in the design system', () => {
    for (const t of ['--error', '--border', '--radius', '--text-sm', '--space-xs', '--space-sm', '--space-md', '--leading-normal']) {
        assert.match(variables, new RegExp(`${t}:`), `${t} defined`);
    }
});
