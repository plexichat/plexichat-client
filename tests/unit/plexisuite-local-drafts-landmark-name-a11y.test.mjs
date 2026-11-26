/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSuite launcher
 * "Local drafts" recoverable-drafts panel is a <section> that had no
 * accessible name. An unnamed <section> is a generic container rather than a
 * named region landmark, so screen-reader landmark navigation cannot find or
 * jump to the panel while its sibling launcher panels are named. Scalar /
 * attribute source assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC_URL = new URL('../../src/js/suite/launcher/domain-view.js', import.meta.url);

function localDraftsSectionBlock() {
    const src = readFileSync(SRC_URL, 'utf8');
    const anchor = src.indexOf("section.className = 'plexisuite-local-drafts'");
    assert.ok(anchor >= 0, 'renderLocalDrafts must keep the plexisuite-local-drafts section');
    const start = src.lastIndexOf('const section = document.createElement', anchor);
    assert.ok(start >= 0, 'section creation must precede its class assignment');
    const end = src.indexOf("const heading = document.createElement('h4')", anchor);
    assert.ok(end > anchor, 'local drafts block must be bounded by its heading');
    return src.slice(start, end);
}

test('PlexiSuite local-drafts panel keeps its plexisuite-local-drafts class', () => {
    assert.match(localDraftsSectionBlock(), /section\.className\s*=\s*['"]plexisuite-local-drafts['"]/);
});

test('PlexiSuite local-drafts panel exposes a named region landmark', () => {
    const block = localDraftsSectionBlock();
    const label = block.match(/section\.setAttribute\(\s*['"]aria-label['"]\s*,\s*['"]([^'"]+)['"]\s*\)/);
    assert.ok(label, 'local drafts section must carry a non-empty aria-label to register as a named region');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /draft/i, 'accessible name identifies the local drafts panel');
});

test('local-drafts landmark name is self-contained, not a dangling aria-labelledby', () => {
    const block = localDraftsSectionBlock();
    assert.equal(/section\.setAttribute\(\s*['"]aria-labelledby['"]/.test(block), false,
        'accessible name is provided by aria-label directly');
});
