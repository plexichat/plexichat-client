/**
 * A11y regression: links inserted by the PlexiScribe link dialog / toolbar open
 * in a new tab but used to expose only the visible text as their accessible
 * name. The marks-based link path in editor.js already appends the shared
 * visually hidden hint; this covers the DOM-selection insertion path.
 * Single attribute / text reads only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { wrapSelectionInLink } = await import(
    '../../src/js/plexiscribe/format.js'
);

test('inserted blank-target link exposes the new-tab hint exactly once', () => {
    const inserted = [];
    const range = {
        insertNode(node) { inserted.push(node); },
        setStartAfter() {},
        collapse() {},
    };
    const selection = {
        rangeCount: 1,
        getRangeAt() { return range; },
        toString() { return 'Docs'; },
        removeAllRanges() {},
        addRange() {},
    };
    window.getSelection = () => selection;

    assert.equal(wrapSelectionInLink('https://example.com/docs', 'Docs'), true);
    const anchor = inserted[0];
    assert.equal(anchor.getAttribute('target'), '_blank');
    assert.equal(anchor.getAttribute('rel'), 'noopener noreferrer');

    const hints = anchor.querySelectorAll('span.pcx-sr-only');
    assert.equal(hints.length, 1, 'exactly one visually hidden hint');
    assert.equal(hints[0].textContent, ' (opens in a new tab)');
});
