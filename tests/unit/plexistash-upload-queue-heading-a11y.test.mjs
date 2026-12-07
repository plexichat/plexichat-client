// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiStash floating
// upload-queue overlay panel titled itself with a bare <strong> ("Uploads"),
// so screen-reader heading navigation could not reach the visible panel title.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

function queuePanelSource() {
    const s = src();
    const start = s.indexOf('function ensureQueuePanel(');
    assert.ok(start >= 0, 'ensureQueuePanel must be defined');
    // The function has an early `return queueList;` guard and a final one;
    // take the final occurrence within the panel-construction window.
    const window = s.slice(start, start + 2500);
    const end = window.lastIndexOf('return queueList;');
    assert.ok(end > 0, 'ensureQueuePanel body must be bounded');
    return window.slice(0, end);
}

test('upload queue panel title exposes level-2 heading semantics', () => {
    const body = queuePanelSource();
    assert.match(body, /const title = document\.createElement\('strong'\)/, 'title element preserved');
    assert.match(body, /title\.textContent = 'Uploads'/, 'visible title text preserved');
    assert.match(body, /title\.setAttribute\('role', 'heading'\)/, 'title declares role=heading');
    assert.match(body, /title\.setAttribute\('aria-level', '2'\)/, 'title declares aria-level=2');
});

test('upload queue panel structure and controls are preserved', () => {
    const s = src();
    assert.ok(s.includes("queuePanel.setAttribute('role', 'status');"), 'live-region role preserved');
    assert.ok(s.includes("queuePanel.setAttribute('aria-label', 'Upload progress');"), 'panel name preserved');
    assert.ok(s.includes("head.className = 'plexistash-upload-queue-head';"), 'head class preserved');
    assert.ok(s.includes("close.setAttribute('aria-label', 'Dismiss upload list');"), 'dismiss control preserved');
});
