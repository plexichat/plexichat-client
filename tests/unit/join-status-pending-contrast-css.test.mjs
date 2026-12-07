/**
 * Join-panel pending state - scalar CSS/JS text assertions only.
 *
 * join.js admits `pending` into JOIN_KNOWN_STATUSES and paints the Join panel
 * dot via `.Join-status.<state>`. join.css styled that state with a bare amber
 * literal (#faa61a) on a 15% amber wash; in the light theme that pair measured
 * ~1.6:1, so a pending Join read as inert. The pending ink now comes from the
 * theme-aware --warning token (the same in-progress ink the voice status row
 * uses). No happy-dom DOM construction or deep diff.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const CSS = read('../../src/css/join.css');
const JS = read('../../src/js/join.js');
const VARIABLES = read('../../src/css/base/variables.css');

function ruleBody(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = plain.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the pending join status is emitted by the app JS (non-vacuity)', () => {
    assert.match(
        JS,
        /JOIN_KNOWN_STATUSES\s*=\s*\[[^\]]*['"]pending['"]/,
        'pending must be an admitted Join status',
    );
    assert.match(
        JS,
        /Join-status \$\{state\}/,
        'joinStatusClass must emit the .Join-status.<state> modifier',
    );
});

test('.Join-status.pending ink comes from the --warning token', () => {
    const rule = ruleBody('.Join-status.pending');
    const color = rule.match(/^\s*color:\s*([^;]+);/m);
    assert.ok(color, 'pending rule must set an explicit text colour');
    assert.equal(color[1].trim(), 'var(--warning)', 'no bare amber literal for pending ink');
});

test('the warning token exists and other join states remain intact', () => {
    assert.match(VARIABLES, /--warning:\s*oklch\(/, 'the theme-aware warning token is defined');
    assert.doesNotThrow(() => ruleBody('.Join-status'), 'base status rule preserved');
    assert.doesNotThrow(() => ruleBody('.Join-status.active'), 'active state preserved');
    assert.doesNotThrow(() => ruleBody('.Join-status.broken'), 'broken state preserved');
});
