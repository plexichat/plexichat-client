/**
 * WCAG 4.1.2 regression: the PlexiStash preview fullscreen toggle declared
 * aria-pressed, and its click / fullscreenchange siblings kept it in sync,
 * but the F-key shortcut path toggled fullscreen without rewriting the
 * announced state. Scalar/attribute assertions only -- plain stubs, no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isFullscreen, setFullscreenPressed } from '../../src/js/suite/apps/plexistash/fullscreen-aria.js';

function mockButton() {
    const attrs = {};
    return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setFullscreenPressed writes the exact ARIA string', () => {
    const b = mockButton();
    assert.equal(setFullscreenPressed(b, true), 'true');
    assert.equal(b.attrs['aria-pressed'], 'true');
    assert.equal(setFullscreenPressed(b, false), 'false');
    assert.equal(b.attrs['aria-pressed'], 'false');
    assert.equal(setFullscreenPressed(null, true), 'true');
});

test('isFullscreen derives the pressed state from the live fullscreen element', () => {
    const body = { contains: (node) => node === 'stage' };
    assert.equal(isFullscreen({ fullscreenElement: null }, body), false);
    assert.equal(isFullscreen({ fullscreenElement: 'stage' }, body), true);
    assert.equal(isFullscreen({ fullscreenElement: 'elsewhere' }, body), false);
    assert.equal(isFullscreen(null, body), false);
});

test('every fullscreen toggle path syncs aria-pressed from the current state', () => {
    const src = readFileSync(new URL('../../src/js/suite/apps/plexistash/viewer.js', import.meta.url), 'utf8');
    assert.equal(src.includes("import { isFullscreen, setFullscreenPressed } from './fullscreen-aria.js';"), true, 'helper imported');
    assert.equal(src.includes('setFullscreenPressed(fullscreenBtn, isFullscreen(document, body));'), true, 'sync derives current state');
    assert.equal(src.includes('onFullscreen: () => { void toggleFullscreen(body); syncFullscreen(); },'), true, 'click path sync');
    assert.equal(src.includes("case 'fullscreen': toggleFullscreen(body); syncFullscreen(); break;"), true, 'keyboard path sync');
});
