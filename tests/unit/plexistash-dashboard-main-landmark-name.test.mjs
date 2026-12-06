// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiStash dashboard's
// main content pane was a <section> with no accessible name. An unnamed
// <section> is a generic container rather than a named region landmark, so
// screen-reader users could not find or jump to the file-manager area while
// its sibling panes (navigation, views, commands) were all named. Assertions
// read only scalar source text -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC_URL = new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url);

function mainSectionBlock() {
    const src = readFileSync(SRC_URL, 'utf8');
    const start = src.indexOf("const main = document.createElement('section')");
    assert.ok(start >= 0, 'stash dashboard must create a main content section');
    const classIndex = src.indexOf("main.className = 'plexistash-main'", start);
    assert.ok(classIndex >= 0, 'main pane must keep its plexistash-main class');
    const end = src.indexOf('\n', classIndex + 40);
    return src.slice(start, end >= 0 ? end : src.length);
}

test('PlexiStash dashboard main pane still carries its plexistash-main class', () => {
    assert.match(mainSectionBlock(), /main\.className\s*=\s*['"]plexistash-main['"]/);
});

test('PlexiStash dashboard main pane exposes a named region landmark', () => {
    const block = mainSectionBlock();
    assert.match(
        block,
        /main\.setAttribute\(\s*['"]aria-label['"]\s*,\s*['"][^'"]+['"]\s*\)/,
        'main pane must carry a non-empty aria-label so it registers as a named region',
    );
});
