/**
 * PlexiStash upload progress bar visibility (scalar CSS/JS contract check).
 *
 * Both upload row renderers emit `.plexistash-upload-bar-track` /
 * `.plexistash-upload-bar`, but the only styling lived in upload.js's inline
 * style object. createUploadTaskRow() (upload-queue.js) emits bare spans and
 * writes just the fill width: an inline span ignores width, and a fill with no
 * height or background paints nothing, so its progressbar was invisible.
 * This guard asserts the shared classes are painted from the stylesheet and
 * that the row is the containing block for the pinned track. Source-text and
 * attribute assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const PLEXISTASH_CSS = fs.readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url), 'utf8');
const UPLOAD_JS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url), 'utf8');
const UPLOAD_QUEUE_JS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/upload-queue.js', import.meta.url), 'utf8');

function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const m = re.exec(source);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule`);
    return m[1];
}

test('both queue-row renderers emit the shared progress class names', () => {
    assert.match(UPLOAD_JS, /barTrack\.className = 'plexistash-upload-bar-track'/);
    assert.match(UPLOAD_JS, /bar\.className = 'plexistash-upload-bar'/);
    assert.match(UPLOAD_QUEUE_JS, /track\.className = 'plexistash-upload-bar-track'/);
    assert.match(UPLOAD_QUEUE_JS, /bar\.className = 'plexistash-upload-bar'/);
});

test('the task-row renderer leaves the fill unpainted, driving only its width', () => {
    assert.match(UPLOAD_QUEUE_JS, /bar\.style\.width = `\$\{percent\}%`/,
        'the fill width is the one style the renderer sets');
    assert.doesNotMatch(UPLOAD_QUEUE_JS,
        /(?:bar|track)\.style\.(?:display|height|background|position|borderRadius)/,
        'no inline paint: visibility must come from the shared stylesheet');
});

test('the shared track is a visible, themed surface pinned to the row', () => {
    const body = ruleBody(PLEXISTASH_CSS, '.plexistash-upload-bar-track');
    assert.match(body, /position:\s*absolute\s*;/);
    assert.match(body, /height:\s*3px\s*;/);
    assert.match(body, /background:\s*var\(--bg-tertiary\)\s*;/);
    assert.match(body, /pointer-events:\s*none\s*;/);
});

test('the shared fill is a block box with themed ink so its width paints', () => {
    const body = ruleBody(PLEXISTASH_CSS, '.plexistash-upload-bar');
    assert.match(body, /display:\s*block\s*;/,
        'an inline span ignores the width the renderer sets');
    assert.match(body, /height:\s*100%\s*;/);
    assert.match(body, /background:\s*var\(--accent\)\s*;/);
    assert.match(body, /transition:\s*width\s+var\(--dur-fast\)\s+linear\s*;/);
});

test('the upload row is the containing block for the pinned track', () => {
    const body = ruleBody(PLEXISTASH_CSS, '.plexistash-upload-row');
    assert.match(body, /position:\s*relative\s*;/);
});
