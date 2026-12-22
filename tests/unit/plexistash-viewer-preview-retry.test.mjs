// A failed Stash media preview used to be a dead end: the stage painted a
// static fallback with no action, so the only recovery was closing and
// reopening the viewer (and a mounted <img>/<video> that errored after its URL
// resolved left a blank frame). The failure state must offer a Retry that
// re-runs the permission-checked load in place and mounts the media when it
// succeeds.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
window.renderSpinner = () => '<span class="skeleton"></span>';

let failRedeem = true;
let ticketCalls = 0;
globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes('/download-ticket/redeem')) {
        if (failRedeem) {
            failRedeem = false;
            throw new Error('network down');
        }
        return { ok: true, status: 200, json: async () => ({ media_url: 'https://cdn.example/a.png' }) };
    }
    if (target.includes('/download-ticket')) {
        ticketCalls += 1;
        return { ok: true, status: 200, json: async () => ({ ticket: `ticket-${ticketCalls}` }) };
    }
    return { ok: true, status: 200, text: async () => '' };
};

const { openStashViewer } = await import('../../src/js/suite/apps/plexistash/viewer.js');

const flush = async () => {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    await new Promise((resolve) => { setTimeout(resolve, 0); });
};

const fileItem = (id) => ({
    id,
    title: `${id}.png`,
    item_type: 'file',
    metadata: { content_type: 'image/png' },
});

function latestStage() {
    const overlays = document.querySelectorAll('.plexistash-viewer-overlay');
    return overlays[overlays.length - 1]?.querySelector('.plexistash-viewer-stage');
}

after(() => window.happyDOM?.cancelAsync?.());

test('a failed preview load offers a retry that re-runs the load and mounts the media', async () => {
    const viewer = openStashViewer(fileItem('retry-me'));
    const stage = latestStage();
    await flush();

    const retry = stage.querySelector('.plexistash-viewer-retry');
    assert.ok(retry, 'a failed load must offer a retry control');
    assert.equal(retry.tagName, 'BUTTON');
    assert.equal(retry.type, 'button');
    assert.match(retry.textContent, /retry/i);
    assert.match(stage.textContent, /Preview unavailable/);
    assert.equal(stage.querySelector('img'), null, 'no blank frame is left mounted');

    const callsBefore = ticketCalls;
    retry.click();
    await flush();

    assert.equal(ticketCalls, callsBefore + 1, 'retry re-requests the media');
    assert.equal(stage.querySelector('.plexistash-viewer-retry'), null, 'the retry clears after success');
    const img = stage.querySelector('img');
    assert.ok(img, 'the media mounts after a successful retry');
    assert.equal(img.alt, 'retry-me.png');
    assert.equal(stage.getAttribute('aria-busy'), 'false');
    viewer.close();
});

test('a mounted media element that errors falls back to the retry control', async () => {
    failRedeem = false;
    const viewer = openStashViewer(fileItem('broken-frame'));
    const stage = latestStage();
    await flush();

    const img = stage.querySelector('img');
    assert.ok(img, 'the media mounted before the error');
    img.dispatchEvent(new window.Event('error'));

    assert.equal(stage.querySelector('img'), null, 'the broken frame is replaced');
    assert.ok(stage.querySelector('.plexistash-viewer-retry'), 'the error is retryable');
    assert.match(stage.textContent, /Preview unavailable/);
    viewer.close();
});
