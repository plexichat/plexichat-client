// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum "View controls"
// panel is titled by a role="heading" aria-level="2" node (shared makePanel),
// but its two section headings were <h4>, skipping level 3 in the panel outline.
// Assertions read only scalar tag/source data -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const VIEWS_URL = new URL('../../src/js/suite/apps/plexisum/workspace/panels-views.js', import.meta.url);
const FEATURES_URL = new URL('../../src/js/suite/apps/plexisum/workspace/panels-features.js', import.meta.url);
const CSS_URL = new URL('../../src/css/suite/plexisum.css', import.meta.url);

function viewControlsSource() {
    return readFileSync(VIEWS_URL, 'utf8');
}

test('View controls panel title is a level-2 heading', () => {
    const src = readFileSync(FEATURES_URL, 'utf8');
    assert.match(src, /setAttribute\(\s*'role'\s*,\s*'heading'\s*\)/,
        'shared makePanel must keep a heading-role title');
    assert.match(src, /setAttribute\(\s*'aria-level'\s*,\s*'2'\s*\)/,
        'shared makePanel title must stay at aria-level 2');
});

test('View controls sections are h3 so the outline never skips h2 -> h4', () => {
    const src = viewControlsSource();
    assert.match(src, /<h3>Freeze panes<\/h3>/,
        'Freeze panes must be an h3 beneath the level-2 panel title');
    assert.match(src, /<h3>Hide rows & columns<\/h3>/,
        'Hide rows & columns must be an h3 beneath the level-2 panel title');
    assert.doesNotMatch(src, /<h4>Freeze panes<\/h4>/, 'no level-4 skip for Freeze panes');
    assert.doesNotMatch(src, /<h4>Hide rows & columns<\/h4>/, 'no level-4 skip for Hide rows & columns');
});

test('View controls section styling follows the h3 headings', () => {
    const css = readFileSync(CSS_URL, 'utf8');
    assert.match(css, /\.plexisum-view-section h3\s*\{/,
        'section heading styles must target h3 so appearance is unchanged');
    assert.doesNotMatch(css, /\.plexisum-view-section h4\s*\{/,
        'stale h4 selector must not remain');
});
