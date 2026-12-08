/**
 * Regression: explicit page breaks must survive into the printed/PDF document.
 *
 * Page-break markers are class-based (`preparePageBreaks` normalises legacy
 * inline markers and removes their style attribute), and printDocument()
 * writes a brand-new document that does not load the app stylesheet. Unless
 * the print document restates `.plexiscribe-page-break`, the marker prints as
 * an empty div and every inserted break is silently ignored.
 *
 * Source-text assertions only -- no DOM construction and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscribe.js', import.meta.url), 'utf8');

function printDocumentRegion() {
    const start = SRC.indexOf('function printDocument(');
    assert.notEqual(start, -1, 'printDocument must exist');
    const end = SRC.indexOf('// ---- Collaboration', start);
    assert.ok(end > start, 'printDocument region must be delimited');
    return SRC.slice(start, end);
}

test('print document restates the page-break marker rule', () => {
    const region = printDocumentRegion();
    const rule = region.match(/\.plexiscribe-page-break\{([^}]*)\}/);
    assert.ok(rule, 'print stylesheet must carry a .plexiscribe-page-break rule');
    assert.match(rule[1], /(?:^|;)break-before:\s*page(?:;|$)/, 'modern break property');
    assert.match(rule[1], /(?:^|;)page-break-before:\s*always(?:;|$)/, 'legacy break property');
});

test('print page-break marker stays visually inert', () => {
    const region = printDocumentRegion();
    const rule = region.match(/\.plexiscribe-page-break\{([^}]*)\}/);
    assert.ok(rule);
    assert.match(rule[1], /(?:^|;)height:\s*0(?:;|$)/, 'marker must not consume a line');
    assert.match(rule[1], /(?:^|;)margin:\s*0(?:;|$)/, 'marker must not add spacing');
    assert.match(rule[1], /(?:^|;)border:\s*0(?:;|$)/, 'editor-only dashed rule must not print');
});
