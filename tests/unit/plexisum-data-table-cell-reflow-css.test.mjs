/**
 * Reflow regression for the PlexiSum data-table cells.
 *
 * Committed CSS gave .plexisum-data-table th/td only `white-space: nowrap`,
 * with no overflow/text-overflow/min-width cap. Sheet values are user-authored
 * and may be a single unbreakable token; the table lives in
 * .plexisum-data-table-stage (a width:100% flex column with no horizontal
 * clipping), so one long value widened the table beyond the panel and pushed
 * the surrounding chrome out of view. The sibling .plexisum-local-table cells
 * already use the max-width/ellipsis pattern; data-table cells now match it.
 *
 * Reads CSS from committed HEAD blobs via `git cat-file` and uses scalar
 * string assertions only -- no happy-dom DOM construction and no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function headBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync(
        'git',
        ['-C', REPO_ROOT, 'cat-file', '-p', 'HEAD:' + relPath],
        { encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 },
    ).replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Declaration body for an exact selector, brace-balanced. */
function ruleBody(source, selector) {
    const marker = selector + ' {';
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced CSS block: ${selector}`);
}

const CSS = headBlob('src/css/suite/plexisum.css');
const CELLS = '.plexisum-data-table th,\n.plexisum-data-table td';
const LOCAL_CELLS = '.plexisum-local-table th,\n.plexisum-local-table td';

test('data-table cells keep their single-line, token-styled box', () => {
    const rule = ruleBody(CSS, CELLS);
    assert.match(rule, /white-space:\s*nowrap\s*;/);
    assert.match(rule, /padding:\s*6px 8px\s*;/);
    assert.match(rule, /border:\s*1px solid var\(--border\)\s*;/);
    assert.match(rule, /text-align:\s*left\s*;/);
    assert.doesNotMatch(rule, /font-size|color|background/);
});

test('long user data truncates instead of widening the flex stage', () => {
    const rule = ruleBody(CSS, CELLS);
    assert.match(rule, /max-width:\s*220px\s*;/);
    assert.match(rule, /overflow:\s*hidden\s*;/);
    assert.match(rule, /text-overflow:\s*ellipsis\s*;/);
    assert.doesNotMatch(rule, /white-space:\s*(normal|pre-wrap|pre-line)/);
});

test('the sibling local table keeps the same ellipsis treatment', () => {
    const local = ruleBody(CSS, LOCAL_CELLS);
    assert.match(local, /max-width:\s*220px\s*;/);
    assert.match(local, /overflow:\s*hidden\s*;/);
    assert.match(local, /text-overflow:\s*ellipsis\s*;/);
    assert.match(local, /white-space:\s*nowrap\s*;/);
});

test('the bounded flex stage and sticky header are unchanged (non-vacuity)', () => {
    assert.match(
        ruleBody(CSS, '.plexisum-solver-stage,\n.plexisum-data-table-stage,\n.plexisum-print-preview'),
        /width:\s*100%\s*;/,
    );
    assert.match(
        ruleBody(CSS, '.plexisum-solver-stage,\n.plexisum-data-table-stage'),
        /display:\s*flex\s*;/,
    );
    const head = ruleBody(CSS, '.plexisum-data-table thead th');
    assert.match(head, /position:\s*sticky\s*;/);
    assert.match(head, /z-index:\s*var\(--z-sticky\)\s*;/);
});
