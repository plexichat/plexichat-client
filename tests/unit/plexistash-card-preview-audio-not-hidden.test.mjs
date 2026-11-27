/**
 * A11Y regression: PlexiStash home card audio previews carry native,
 * keyboard-operable controls (play/pause, seek, volume). Their wrapper must
 * not be aria-hidden, or a control a sighted keyboard user can tab to and
 * operate is unreachable by assistive tech — leaving the named player
 * effectively unreachable. Scalar source-contract assertions only; no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
    'utf8',
);

function cardPreviewBody() {
    const start = SOURCE.indexOf('export function createStashCardPreview(item, resolveUrl) {');
    assert.ok(start >= 0, 'expected createStashCardPreview in stash-home.js');
    const end = SOURCE.indexOf('\nconst STASH_VIEW_MODE_KEY', start);
    assert.ok(end >= 0, 'expected end of createStashCardPreview');
    return SOURCE.slice(start, end);
}

function mediaBranch(kind) {
    const body = cardPreviewBody();
    const start = body.indexOf(`} else if (kind === '${kind}') {`);
    assert.ok(start >= 0, `expected a '${kind}' preview branch`);
    const end = body.indexOf("addEventListener('error', removeOnError);", start);
    assert.ok(end >= 0, `expected the '${kind}' branch error hook`);
    return body.slice(start, end);
}

test('card audio preview keeps named native controls', () => {
    const branch = mediaBranch('audio');
    assert.match(branch, /createElement\('audio'\)/);
    assert.match(branch, /setAttribute\('aria-label',/);
    assert.match(branch, /Audio preview:/);
    assert.match(branch, /\.controls = true/);
});

test('card preview wrapper is not unconditionally aria-hidden', () => {
    const lines = cardPreviewBody().split('\n').map((line) => line.trim());
    assert.ok(
        !lines.includes("thumb.setAttribute('aria-hidden', 'true');"),
        'the media wrapper must not be unconditionally aria-hidden',
    );
    assert.ok(
        lines.includes("if (kind !== 'audio') thumb.setAttribute('aria-hidden', 'true');"),
        'hide the decorative wrapper only for non-interactive preview kinds',
    );
});
