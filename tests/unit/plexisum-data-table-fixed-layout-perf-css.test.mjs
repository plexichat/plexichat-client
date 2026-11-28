/**
 * Perf guard: PlexiSum's large data table uses a fixed table layout.
 *
 * renderTable() builds `.plexisum-data-table` grids for the data-table,
 * sort/filter, pivot, print and CF-preview panels and swaps them into the DOM
 * on every recompute. With the default `table-layout: auto` the browser
 * re-reads every cell to size columns on each re-render. `table-layout: fixed`
 * plus an explicit cell width sizes columns from the first row only while the
 * existing cap + ellipsis preserves the rendered box.
 *
 * Stylesheet and script are read from committed HEAD blobs via git cat-file;
 * scalar/string assertions only - no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
    return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
        env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const committed = (rel) => git('cat-file', 'blob', `${HEAD}:${rel}`);

const css = committed('src/css/suite/plexisum.css');
const sharing = committed('src/js/suite/apps/plexisum/workspace/panels-sharing.js');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('large data table opts into fixed layout with an explicit column width', () => {
    const table = ruleFor(css, '.plexisum-data-table');
    assert.match(table, /table-layout:\s*fixed\s*;/, 'column widths must not be recomputed from every cell');
    assert.match(table, /width:\s*100%\s*;/, 'table still fills its stage');
    assert.match(table, /border-collapse:\s*collapse\s*;/, 'collapse borders unchanged');

    const cells = ruleFor(css, '.plexisum-data-table th,\n.plexisum-data-table td');
    assert.match(cells, /width:\s*220px\s*;/, 'explicit column width for fixed layout');
    assert.match(cells, /max-width:\s*220px\s*;/, 'existing 220px cap preserved');
});

test('fixed layout keeps the single-line ellipsis geometry', () => {
    const cells = ruleFor(css, '.plexisum-data-table th,\n.plexisum-data-table td');
    for (const decl of [
        'padding: 6px 8px',
        'border: 1px solid var(--border)',
        'text-align: left',
        'overflow: hidden',
        'text-overflow: ellipsis',
        'white-space: nowrap',
    ]) {
        assert.ok(cells.includes(decl), `${decl} must be preserved`);
    }
});

test('the re-rendered table still carries the class that selects the rule', () => {
    assert.match(sharing, /function renderTable\(grid\)/);
    assert.match(sharing, /table\.className\s*=\s*'plexisum-data-table'/);
});
