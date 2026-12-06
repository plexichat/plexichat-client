/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum "Keyboard
 * shortcuts" help overlay renders each shortcut group as a <section> that had
 * no accessible name. An unnamed <section> is a generic container rather than
 * a named region landmark, so screen-reader landmark navigation cannot jump to
 * a shortcut group while the surrounding dialog itself is named. Scalar /
 * attribute source assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC_URL = new URL('../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js', import.meta.url);

function shortcutGroupBlock() {
    const src = readFileSync(SRC_URL, 'utf8');
    const anchor = src.indexOf("section.className = 'pssh-group'");
    assert.ok(anchor >= 0, 'shortcut help must keep the pssh-group section');
    const start = src.lastIndexOf("doc.createElement('section')", anchor);
    assert.ok(start >= 0, 'section creation must precede its class assignment');
    const end = src.indexOf("doc.createElement('h3')", anchor);
    assert.ok(end > anchor, 'shortcut group block must be bounded by its heading');
    return src.slice(start, end);
}

test('PlexiSum shortcut groups keep the pssh-group class', () => {
    assert.match(shortcutGroupBlock(), /section\.className\s*=\s*['"]pssh-group['"]/);
});

test('PlexiSum shortcut groups expose a named region landmark', () => {
    const block = shortcutGroupBlock();
    const label = block.match(/section\.setAttribute\(\s*['"]aria-label['"]\s*,\s*([^\n;]+)\)\s*;/);
    assert.ok(label, 'shortcut group section must carry a non-empty aria-label to register as a named region');
    assert.match(label[1], /\$\{group\}/, 'accessible name is derived from the group name');
    assert.match(label[1], /shortcuts/i, 'accessible name identifies the shortcut group');
});

test('shortcut group landmark name is self-contained, not a dangling aria-labelledby', () => {
    const block = shortcutGroupBlock();
    assert.equal(/section\.setAttribute\(\s*['"]aria-labelledby['"]/.test(block), false,
        'accessible name is provided by aria-label directly');
});
