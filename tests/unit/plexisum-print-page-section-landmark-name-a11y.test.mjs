/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): each printed page in
 * PlexiSum's standalone print document is emitted as a <section>. An unnamed
 * <section> is a generic container rather than a named region landmark, so
 * screen-reader landmark navigation cannot jump to individual printed pages.
 * Scalar / attribute source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url),
    'utf8',
);

function printPageSectionTemplate() {
    const m = SRC.match(/<section\b[^>]*\bclass="[^"]*print-page[^"]*"[^>]*>/i);
    assert.ok(m, 'print document must emit a <section class="print-page">');
    return m[0];
}

test('print page section keeps the print-page class', () => {
    assert.match(printPageSectionTemplate(), /class="[^"]*print-page[^"]*"/);
});

test('print page section exposes a non-empty accessible name', () => {
    const tag = printPageSectionTemplate();
    const label = tag.match(/\baria-label="([^"]+)"/);
    assert.ok(label, 'print page section has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /print page/i, 'accessible name identifies the printed page');
});

test('print page name is self-contained, not a dangling aria-labelledby', () => {
    assert.equal(/\baria-labelledby=/.test(printPageSectionTemplate()), false,
        'accessible name is provided by aria-label directly');
});
