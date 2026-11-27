/**
 * Roles-list load-error state — distinct visual treatment, scalar assertions only.
 *
 * loadServerRoles() (src/js/modules/servers/parts/server-roles.js) paints a
 * terminal failure as `.error` ("Failed to load roles" + Retry) and a benign
 * no-roles state as `.empty` ("No roles yet"). members.css styled both — plus
 * `.loading` — with one identical grouped block of muted, centred ink, so the
 * error read exactly like the empty state. A dedicated `.roles-list .error`
 * rule now adds themed error ink and a dashed-outline shape cue and stacks the
 * retry under the copy. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/members.css'));
const variables = read('../../src/css/base/variables.css');
const rolesJs = read('../../src/js/modules/servers/parts/server-roles.js');

/** All declaration bodies for an exact `selector { ... }` rule. */
function blocksFor(selector) {
    const out = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) out.push(m[2]);
    }
    return out;
}

test('roles renderer emits loading, error and empty states (non-vacuity)', () => {
    assert.match(rolesJs, /showElementLoading\(list, 'Loading roles\.\.\.'\)/, 'loading state painted');
    assert.match(rolesJs, /class="error"[^>]*role="alert"/, 'error state emitted with alert role');
    assert.match(rolesJs, /Failed to load roles/, 'error copy present');
    assert.match(rolesJs, /class="btn btn-secondary roles-list-retry"/, 'retry action emitted');
    assert.match(rolesJs, /class="empty"/, 'empty state emitted');
    assert.match(rolesJs, /No roles yet/, 'empty copy present');
});

test('loading, error and empty still share the grouped muted rule', () => {
    const b = blocksFor('.roles-list .loading');
    assert.equal(b.length, 1, 'single grouped rule');
    assert.match(b[0], /color:\s*var\(--text-muted\)\s*;/, 'generic muted ink');
    assert.doesNotMatch(b[0], /--error/, 'grouped rule has no error treatment');
    for (const sel of ['.roles-list .error', '.roles-list .empty']) {
        assert.ok(blocksFor(sel).some((blk) => blk === b[0]), `${sel} shares the grouped block`);
    }
});

test('error state has its own dedicated rule', () => {
    assert.ok(blocksFor('.roles-list .error').length >= 2, 'error rule beyond the grouped block');
});

test('dedicated error rule uses themed ink and a non-colour shape cue', () => {
    const dedicated = blocksFor('.roles-list .error').find((b) => /color:\s*var\(--error\)/.test(b));
    assert.ok(dedicated, 'dedicated error rule found');
    assert.match(dedicated, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(dedicated, /outline:\s*1px dashed\s+/, 'dashed outline is a shape cue');
    assert.match(dedicated, /outline-offset:\s*-1px\s*;/, 'layout-neutral inset outline');
    assert.match(dedicated, /flex-direction:\s*column\s*;/, 'retry stacks under the copy');
    assert.match(dedicated, /gap:\s*var\(--space-sm\)\s*;/, 'token spacing');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    const dedicated = blocksFor('.roles-list .error').find((b) => /color:\s*var\(--error\)/.test(b));
    assert.doesNotMatch(dedicated, noHex, 'dedicated rule must use tokens');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--radius', '--space-sm']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('shared empty state layout remains intact', () => {
    const b = blocksFor('.roles-list .empty');
    assert.equal(b.length, 1, 'empty keeps its single grouped rule');
    assert.match(b[0], /display:\s*flex\s*;/, 'still a flex container');
    assert.match(b[0], /justify-content:\s*center\s*;/, 'still centred');
});
