// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum conditional
// formatting panel is a role="dialog" whose visible title was a bare <strong>.
// A screen-reader user could not reach that title through heading navigation.
// Give it role=heading (level 2). Scalar source assertions only -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url);

function formatRulesPanelBody() {
    const src = readFileSync(SRC, 'utf8');
    const start = src.indexOf('async function openFormatRulesPanel()');
    assert.ok(start >= 0, 'panels-formatting.js must define openFormatRulesPanel');
    const end = src.indexOf('async function toggleFreeze()', start + 1);
    assert.ok(end > start, 'openFormatRulesPanel body must be bounded');
    return src.slice(start, end);
}

test('conditional formatting panel is a dialog with a detached-free accessible name', () => {
    const body = formatRulesPanelBody();
    assert.match(body, /panel\.setAttribute\(['"]role['"]\s*,\s*['"]dialog['"]\)/,
        'panel keeps its dialog role');
    assert.match(body, /setAttribute\(['"]aria-label['"]\s*,\s*['"]Conditional formatting rules['"]\)/,
        'panel keeps its accessible name');
});

test('conditional formatting panel visible title exposes level-2 heading semantics', () => {
    const body = formatRulesPanelBody();
    assert.match(
        body,
        /<strong\s+role=["']heading["']\s+aria-level=["']2["']\s*>\s*Conditional formatting\s*<\/strong>/,
        'visible <strong> title must declare role=heading and aria-level=2');
    assert.doesNotMatch(
        body,
        /<strong>\s*Conditional formatting\s*<\/strong>/,
        'bare <strong> title must not remain');
});
