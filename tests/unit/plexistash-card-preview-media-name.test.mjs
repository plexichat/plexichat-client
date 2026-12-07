/**
 * A11Y regression: PlexiStash home card previews render <video>/<audio> media
 * with native controls but no accessible name of their own, so assistive tech
 * announced only "video"/"audio" with no clue which file it was. Scalar
 * source-contract check (attribute list only) — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
    'utf8',
);

/** The body of one media branch in createStashCardPreview, up to its error hook. */
function mediaBranch(kind) {
    const start = SOURCE.indexOf(`} else if (kind === '${kind}') {`);
    assert.ok(start >= 0, `expected a '${kind}' preview branch in createStashCardPreview`);
    const end = SOURCE.indexOf("addEventListener('error', removeOnError);", start);
    assert.ok(end >= 0, `expected the '${kind}' branch to end with its error hook`);
    return SOURCE.slice(start, end);
}

test('stash card video preview exposes a file-specific accessible name', () => {
    const branch = mediaBranch('video');
    assert.match(branch, /createElement\('video'\)/);
    assert.match(branch, /setAttribute\('aria-label',/);
    assert.match(branch, /Video preview:/);
    assert.match(branch, /item\.title/);
});

test('stash card audio preview exposes a file-specific accessible name', () => {
    const branch = mediaBranch('audio');
    assert.match(branch, /createElement\('audio'\)/);
    assert.match(branch, /setAttribute\('aria-label',/);
    assert.match(branch, /Audio preview:/);
    assert.match(branch, /item\.title/);
});

test('audio preview keeps native keyboard-operable controls', () => {
    assert.match(mediaBranch('audio'), /\.controls = true/);
});
