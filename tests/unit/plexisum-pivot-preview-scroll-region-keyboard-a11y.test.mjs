// A11y: PlexiSum pivot previews are height-bounded scroll viewports
// (.plexisum-pivot-stage { overflow:auto; max-height:340px }) whose data tables
// have no focusable cells, so off-screen rows are reachable only by scrolling.
// Each rendered container must be keyboard-focusable and expose a region
// role/name. Scalar/attribute assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const FEATURES_PATH = new URL('../../src/js/suite/apps/plexisum/workspace/panels-features.js', import.meta.url);
const DATA_PATH = new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/suite/plexisum.css', import.meta.url);

function assertNamedScroller(block, variable, name, label) {
    const v = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(block, new RegExp(`${v}\\.setAttribute\\('tabindex',\\s*'0'\\)`), `${label}: container must be in the Tab order`);
    assert.match(block, new RegExp(`${v}\\.setAttribute\\('role',\\s*'region'\\)`), `${label}: container must expose region semantics`);
    assert.match(block, new RegExp(`${v}\\.setAttribute\\('aria-label',\\s*'${name}'\\)`), `${label}: container must have an accessible name`);
}

test('pivot wizard preview scroll container is keyboard focusable and named', async () => {
    const source = await readFile(FEATURES_PATH, 'utf8');
    const match = source.match(/const preview = document\.createElement\('div'\);[\s\S]{0,400}?preview\.className = 'plexisum-pivot-stage';[\s\S]{0,400}?body\.appendChild\(preview\);/);
    assert.ok(match, 'the pivot wizard preview scroll container must be rendered');
    assertNamedScroller(match[0], 'preview', 'Pivot table preview', 'pivot wizard preview');
});

test('saved pivot feature preview scroll container is keyboard focusable and named', async () => {
    const source = await readFile(FEATURES_PATH, 'utf8');
    const match = source.match(/stage\.className = 'plexisum-pivot-stage';[\s\S]{0,400}?const config = \{/);
    assert.ok(match, 'the saved pivot feature preview scroll container must be rendered');
    assertNamedScroller(match[0], 'stage', 'Pivot table preview', 'saved pivot preview');
});

test('sort/filter builder preview scroll container is keyboard focusable and named', async () => {
    const source = await readFile(DATA_PATH, 'utf8');
    const match = source.match(/const preview = document\.createElement\('div'\);[\s\S]{0,400}?preview\.className = 'plexisum-builder-preview plexisum-pivot-stage';[\s\S]{0,400}?body\.appendChild\(preview\);/);
    assert.ok(match, 'the sort/filter builder preview scroll container must be rendered');
    assertNamedScroller(match[0], 'preview', 'Sort and filter preview', 'sort/filter preview');
});

test('pivot preview remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexisum-pivot-stage\s*\{[^}]*overflow:\s*auto[^}]*max-height:\s*340px/,
        'the pivot preview must keep its height-bounded scroll viewport',
    );
});
