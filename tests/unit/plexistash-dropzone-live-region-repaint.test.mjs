// Accessibility regression (WCAG 4.1.3 Status Messages): a file drag fires
// dragenter on every nested element, so the PlexiStash drop announcer used to
// rewrite the identical polite status on each pass and re-announce stale copy.
// Scalar assertions with a tiny textContent stub -- no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setDropAnnouncement } from '../../src/js/suite/apps/plexistash/upload.js';

const DROP_TEXT = 'Drop files or folders to upload to Stash';

function makeRegion(initial = '') {
    let writes = 0;
    let text = initial;
    return {
        get textContent() { return text; },
        set textContent(value) { text = String(value); writes += 1; },
        get writes() { return writes; },
    };
}

test('first drop announcement writes the live text once', () => {
    const region = makeRegion();
    assert.equal(setDropAnnouncement(region, DROP_TEXT), true);
    assert.equal(region.textContent, DROP_TEXT);
    assert.equal(region.writes, 1);
});

test('identical drop repaint does not rewrite the live region', () => {
    const region = makeRegion();
    setDropAnnouncement(region, DROP_TEXT);
    const writes = region.writes;
    for (let i = 0; i < 25; i += 1) {
        assert.equal(setDropAnnouncement(region, DROP_TEXT), false);
    }
    assert.equal(region.writes, writes, 'dragenter storms must not re-announce identical copy');
});

test('clearing and re-showing announces the status again', () => {
    const region = makeRegion();
    setDropAnnouncement(region, DROP_TEXT);
    assert.equal(setDropAnnouncement(region, ''), true);
    assert.equal(region.textContent, '');
    assert.equal(setDropAnnouncement(region, DROP_TEXT), true);
    assert.equal(region.writes, 3);
});

test('missing region is a safe no-op', () => {
    assert.equal(setDropAnnouncement(null, DROP_TEXT), false);
    assert.equal(setDropAnnouncement(undefined, ''), false);
});
