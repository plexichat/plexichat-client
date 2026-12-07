/**
 * PlexiSum find/replace inline error — distinct visual treatment, scalar CSS
 * assertions only (no happy-dom DOM deep-diff).
 *
 * openFindReplace() emits `#psch-find-error.psch-find-error` and
 * flagFieldError() fills it with validation copy, but the committed cascade
 * styled every other `.psch-*` class and not this one: the error text rendered
 * in the dialog's normal primary ink, i.e. an error state with no distinct
 * treatment. A dedicated token-backed rule now gives it error ink and a dashed
 * non-colour cue, with `:empty` hiding the idle node.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/suite/apps/plexisum/local-viewer/search-replace.js');
const css = strip(read('../../src/css/features/suite-workspace-fixes.css'));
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

test('find/replace renders an in-context error node (non-vacuity)', () => {
    assert.match(js, /findError\.className = 'psch-find-error'/, 'error node emitted');
    assert.match(js, /flagFieldError\(find\.id, findError\.id, message\)/, 'validation copy populates it');
});

test('inline error has its own token-backed rule', () => {
    const blocks = blocksFor('.psch-find-error');
    assert.equal(blocks.length, 1, 'one dedicated rule');
    const body = blocks[0];
    assert.match(body, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(body, /font-size:\s*var\(--text-xs\)\s*;/, 'token type size');
    assert.match(body, /border-left:\s*2px dashed var\(--error\)\s*;/, 'non-colour shape cue');
});

test('idle error node is hidden when empty', () => {
    const blocks = blocksFor('.psch-find-error:empty');
    assert.equal(blocks.length, 1, 'one :empty rule');
    assert.match(blocks[0], /display:\s*none\s*;/, 'no empty gutter');
});

test('fix uses only theme tokens (no magic colours)', () => {
    assert.doesNotMatch(blocksFor('.psch-find-error')[0], /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
});

test('referenced tokens exist in the design system', () => {
    for (const t of ['--error', '--text-xs', '--space-2xs', '--space-sm']) {
        assert.match(variables, new RegExp(`${t}:`), `${t} defined`);
    }
});
