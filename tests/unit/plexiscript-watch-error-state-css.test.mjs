/**
 * Regression: the PlexiScript debug workbench watch strip emitted a bare
 * `.has-error` state on failed watch rows (debug-workbench.js
 * renderWatchStrip) with NO matching CSS rule anywhere in the committed tree.
 * A failed evaluation therefore looked identical to a healthy one.
 * plexiscript.css now gives that state error ink via the existing --error
 * token. Scalar/string assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/debug-workbench.js', import.meta.url),
    'utf8',
);

const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-balanced declaration body for the first exact match of `selector`. */
function bodyFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(plain[prev])) prev -= 1;
        if (plain[prev] === ',') continue;
        const open = plain.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} rule not found in plexiscript.css`);
}

test('debug workbench emits the has-error state on failed watch rows', () => {
    assert.match(js, /ps-wb-watch-row' \+ \(result\.ok \? '' : ' has-error'\)/);
});

test('plexiscript.css mounts a rule for the failed watch state', () => {
    const body = bodyFor('.ps-wb-watch-row.has-error');
    assert.ok(body.trim().length > 0, 'has-error rule body must be non-empty');
    assert.match(body, /color:\s*var\(--error\)\s*;/);
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}/);
});

test('failed watch cue does not change row layout', () => {
    const body = bodyFor('.ps-wb-watch-row.has-error');
    assert.doesNotMatch(body, /width:|height:|padding:|margin:|position:|display:/);
});
