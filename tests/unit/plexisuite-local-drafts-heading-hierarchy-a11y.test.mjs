// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSuite launcher
// "Recent work" section is titled by an <h2> and its sibling template
// sections use <h3>, but the "Local drafts" panel titled itself with <h4>,
// skipping level 3 in the screen-reader outline. Assertions are scalar
// source/attribute checks only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const VIEW_URL = new URL('../../src/js/suite/launcher/domain-view.js', import.meta.url);
const SUITE_URL = new URL('../../src/suite.html', import.meta.url);
const CSS_URL = new URL('../../src/css/suite/launcher.css', import.meta.url);

function src(url) {
    return readFileSync(url, 'utf8');
}

test('Recent work launcher section stays a level-2 heading', () => {
    assert.match(src(SUITE_URL), /<h2 id="plexisuite-recent-title">Recent work<\/h2>/,
        'the parent section heading must remain an h2');
});

test('Local drafts panel title is an h3, never an h4', () => {
    const s = src(VIEW_URL);
    assert.match(s, /const heading = document\.createElement\('h3'\);\s*heading\.textContent = 'Local drafts'/,
        'Local drafts title must be an h3 beneath the Recent work h2');
    assert.doesNotMatch(s, /createElement\('h4'\);\s*heading\.textContent = 'Local drafts'/,
        'Local drafts must not skip from h2 to h4');
});

test('Local drafts heading styling follows the h3 title', () => {
    const css = src(CSS_URL);
    assert.match(css, /\.plexisuite-local-drafts h3\s*\{/,
        'heading styles must target h3 so appearance is unchanged');
    assert.doesNotMatch(css, /\.plexisuite-local-drafts h4\s*\{/,
        'stale h4 selector must not remain');
});
