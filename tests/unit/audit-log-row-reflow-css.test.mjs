/**
 * WCAG 1.4.10 reflow guard for the server audit-log rows.
 *
 * server-settings-data.js renders each entry as a flex `.audit-entry` row:
 * `.audit-info` (server-controlled username / action / target name) beside a
 * sibling `.audit-time`. `.audit-info` was `flex: 1` with the default
 * `min-width: auto`, and its text had no wrap opportunity, so a single
 * unbreakable username or target set the column's automatic minimum size and
 * widened the row past the settings pane, clipping the sibling time text.
 *
 * Fix: let the column shrink (`min-width: 0`) and give its text a wrap
 * opportunity (`overflow-wrap: anywhere`). Geometry only.
 *
 * Reads the stylesheet and renderer source directly -- scalar/attribute
 * assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/servers.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/servers/parts/server-settings-data.js');

/** All rules as { selector, body }, comments already stripped. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].replace(/\s+/g, ' ').trim(),
    body: m[2],
}));

function bodyFor(selector) {
    const norm = selector.replace(/\s+/g, ' ').trim();
    const rule = rules.find((r) => r.selector === norm);
    assert.ok(rule, `missing CSS rule: ${selector}`);
    return rule.body;
}

test('audit rows still render server-controlled strings beside the time', () => {
    assert.match(js, /class="audit-entry"/, 'the log is still a list of audit rows');
    assert.match(js, /class="audit-info"/, 'the shrinkable info column still exists');
    assert.match(js, /escapeHtml\(entry\.user\?\.username \|\| 'Unknown'\)/,
        'server-supplied username is still row content');
    assert.match(js, /escapeHtml\(entry\.target_name \|\| ''\)/,
        'server-supplied target name is still row content');
    assert.match(js, /class="audit-time"/, 'the sibling time text remains in the row');
});

test('audit info column is shrinkable so a long token cannot widen the row', () => {
    const block = bodyFor('.audit-info');
    assert.match(block, /\bflex:\s*1\b/, 'info column must still flex to fill the row');
    assert.match(block, /\bmin-width:\s*0\b/,
        'min-width: 0 lets the column shrink below its unbreakable min-content width');
});

test('audit row text has a wrap opportunity once the column can shrink', () => {
    const block = bodyFor('.audit-user, .audit-action, .audit-target');
    assert.match(block, /\boverflow-wrap:\s*anywhere\b/,
        'a long token must break inside the column instead of clipping the sibling');
});

test('the reflow fix is geometry-only', () => {
    for (const selector of ['.audit-info', '.audit-user, .audit-action, .audit-target']) {
        const block = bodyFor(selector);
        assert.doesNotMatch(block, /\bcolor\s*:/, 'no colour declarations');
        assert.doesNotMatch(block, /\bbackground\s*:/, 'no fill declarations');
        assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, 'no hard-coded colours');
    }
});
