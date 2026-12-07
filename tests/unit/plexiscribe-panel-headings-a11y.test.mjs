// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiScribe editor dialog
// is titled by an <h2>, but its five dockable side panels titled themselves
// with <h4>, skipping level 3 in the screen-reader outline. Assertions read
// only scalar tag/selector source data -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const EDITOR = new URL('../../src/js/plexiscribe/modal-ui.js', import.meta.url);
const OUTLINE = new URL('../../src/js/plexiscribe/outline.js', import.meta.url);
const PROOFING = new URL('../../src/js/plexiscribe/proofing-panel.js', import.meta.url);
const HISTORY = new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url);
const ANNOTATIONS = new URL('../../src/js/plexiscribe/annotations.js', import.meta.url);
const CSS = new URL('../../src/css/features/plexiscribe.css', import.meta.url);

function src(url) {
    return readFileSync(url, 'utf8');
}

test('PlexiScribe editor dialog title stays an h2', () => {
    const s = src(EDITOR);
    assert.match(s, /<h2 id="/,
        'the editor dialog title must remain a level-2 heading');
});

test('PlexiScribe side-panel titles are h3, never h4', () => {
    const panels = [
        ['Document map', src(OUTLINE), "createElement('h3')"],
        ['Proofing', src(PROOFING), "createElement('h3')"],
        ['Version history', src(HISTORY), "createElement('h3')"],
        ['change review + Comments', src(ANNOTATIONS), 'createElement("h3")'],
    ];
    for (const [name, s, h3] of panels) {
        assert.ok(s.includes(h3),
            `${name} panel title must be an h3 beneath the h2 editor title`);
        assert.doesNotMatch(s, /createElement\(['"]h4['"]\)/,
            `${name} panel must not skip from h2 to h4`);
    }
});

test('PlexiScribe panel-head styles follow the h3 titles', () => {
    const css = src(CSS);
    for (const head of ['history', 'comments', 'outline', 'proof', 'review']) {
        assert.match(css, new RegExp(`\\.plexiscribe-${head}-head h3\\s*\\{`),
            `.${head} head styles must target h3 so appearance is unchanged`);
        assert.doesNotMatch(css, new RegExp(`\\.plexiscribe-${head}-head h4\\s*\\{`),
            `stale .${head} head h4 selector must not remain`);
    }
});
