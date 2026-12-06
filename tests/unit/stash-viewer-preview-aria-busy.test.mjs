// Opening a Stash file preview replaces the stage with a spinner while the
// permission-checked media URL is resolved over the network. That state is
// purely visual: without aria-busy on the shared stage, screen-reader users
// get no indication that the preview is loading and may read the spinner as
// content. The stage must be busy while the spinner is up and clear once the
// newest preview settles (a superseded preview must not clear its flag).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
window.renderSpinner = () => '<span class="skeleton"></span>';

const gates = [];
let fetchCount = 0;
globalThis.fetch = async (url) => {
    const index = fetchCount++;
    const gate = {};
    gate.promise = new Promise((resolve) => { gate.resolve = resolve; });
    gates[index] = gate;
    await gate.promise;
    const target = String(url);
    if (target.includes('/download-ticket/redeem')) {
        return { ok: true, status: 200, json: async () => ({ media_url: 'https://example.com/a.png' }) };
    }
    if (target.includes('/download-ticket')) {
        return { ok: true, status: 200, json: async () => ({ ticket: 'ticket-1' }) };
    }
    return { ok: true, status: 200, text: async () => '' };
};

const { openStashViewer } = await import('../../src/js/suite/apps/plexistash/viewer.js');

const fileItem = (id) => ({
    id,
    title: `${id}.png`,
    item_type: 'file',
    metadata: { content_type: 'image/png' },
});

function latestStage() {
    const overlays = document.querySelectorAll('.plexistash-viewer-overlay');
    const overlay = overlays[overlays.length - 1];
    return overlay?.querySelector('.plexistash-viewer-stage');
}

const flush = async () => {
    await new Promise((resolve) => { setImmediate(resolve); });
    await new Promise((resolve) => { setImmediate(resolve); });
};
const release = async (index) => {
    gates[index].resolve();
    await flush();
};

after(() => window.happyDOM?.cancelAsync?.());

test('file preview marks the stage busy during the spinner and clears it on completion', async () => {
    const base = fetchCount;
    const viewer = openStashViewer(fileItem('a'));
    const stage = latestStage();

    assert.equal(stage.querySelectorAll('.skeleton').length > 0, true, 'the loading spinner is painted');
    assert.equal(
        stage.getAttribute('aria-busy'),
        'true',
        'the preview stage must announce aria-busy while the spinner is visible',
    );

    await release(base + 0); // download ticket
    await release(base + 1); // ticket redemption

    assert.equal(
        stage.getAttribute('aria-busy'),
        'false',
        'the stage must clear aria-busy once the preview settles',
    );
    viewer.close();
});

test('a superseded preview does not clear the newest preview busy state', async () => {
    const base = fetchCount;
    const first = openStashViewer(fileItem('b'));
    const firstStage = latestStage();
    assert.equal(firstStage.getAttribute('aria-busy'), 'true', 'first preview paints busy spinner');

    const second = openStashViewer(fileItem('c'));
    const secondStage = latestStage();
    assert.equal(secondStage.getAttribute('aria-busy'), 'true', 'second preview paints busy spinner');
    assert.equal(
        firstStage.getAttribute('aria-busy'),
        'false',
        'a superseded stage is handed back as the newer preview takes over',
    );

    // Release only the first preview's ticket + redemption; the newest must
    // stay busy because its own fetch is still pending.
    await release(base + 0);
    await release(base + 2);
    assert.equal(
        secondStage.getAttribute('aria-busy'),
        'true',
        'a stale preview settling must not clear the newer preview busy flag',
    );

    await release(base + 1);
    await release(base + 3);
    assert.equal(
        secondStage.getAttribute('aria-busy'),
        'false',
        'the newest preview clears busy once it settles',
    );
    first.close();
    second.close();
});
