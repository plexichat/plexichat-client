/**
 * UI-250: the no-ArtifactPanel PlexiScript fallback modal header carried
 * `user-select:none` on the whole flex row, so its title text could not be
 * selected or copied — even though the sibling ArtifactPanel path renders the
 * same dialog title as selectable text. The title span now opts back into
 * selection; suppression stays on the header's drag chrome.
 *
 * CSS/markup strings are read from committed blobs via `git cat-file`; scalar
 * assertions only, no happy-dom and no DOM deep-diff. UI250_HEAD may pin a
 * candidate commit for the pre-land check; it defaults to HEAD.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
    return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
        env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
}

const REF = (process.env.UI250_HEAD || git('rev-parse', 'HEAD')).trim();
const js = git('cat-file', 'blob', `${REF}:src/js/plexiscript/lifecycle.js`);
const panelJs = git('cat-file', 'blob', `${REF}:src/js/artifact-panel.js`);

/** Declaration block of an exact injected-CSS selector in ArtifactPanel. */
function injectedBlock(source, selector) {
    const startMarker = `"${selector}{" +`;
    const start = source.indexOf(startMarker);
    assert.notEqual(start, -1, `missing injected CSS rule: ${selector}`);
    const end = source.indexOf('"}" +', start + startMarker.length);
    assert.notEqual(end, -1, `unbalanced CSS block for: ${selector}`);
    return source.slice(start, end);
}

const headerMatch = /header\.style\.cssText = '([^']*)';/.exec(js);
assert.ok(headerMatch, 'fallback header style declaration is live');
const headerStyle = headerMatch[1];

const titleMatch = /header\.innerHTML = '([^']*)';/.exec(js);
assert.ok(titleMatch, 'fallback title markup is live');
const titleMarkup = titleMatch[1];

test('fallback header keeps selection suppression on its drag chrome', () => {
    assert.match(headerStyle, /user-select:\s*none\s*;/, 'header still suppresses selection');
    assert.match(headerStyle, /cursor:\s*move\s*;/, 'drag cue preserved');
    assert.match(headerStyle, /justify-content:\s*space-between\s*;/, 'header layout preserved');
});

test('fallback title opts back into selectable text', () => {
    assert.match(
        titleMarkup,
        /<span style="[^"]*user-select:\s*text\s*;[^"]*">Plexiscript<\/span>/,
        'the visible modal title is selectable/copyable',
    );
});

test('fallback title keeps every visual declaration', () => {
    assert.match(titleMarkup, /font-weight:\s*bold\s*;/);
    assert.match(js, /header\.innerHTML = '<span style="[^"]*">Plexiscript<\/span>'/,
        'title markup is still rendered into the header');
});

test('sibling ArtifactPanel title path already keeps its text copyable', () => {
    const title = injectedBlock(panelJs, '.artifact-panel-title');
    assert.match(title, /user-select:\s*text\s*;/, 'the normal path allows copying the title');
});
