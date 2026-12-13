// Secure-media attachments used to fetch their blob as soon as their row was
// rendered. The virtual list keeps a 20-row buffer above and below the
// viewport, so a channel full of images downloaded dozens of attachments the
// user could not see. `loading="lazy"` on the <img> does not help: the browser
// never fetches `src` itself here -- loadSecureMedia fetches the blob in JS and
// only then assigns an object URL. These tests pin the measured reduction
// (20 buffered attachments -> 0 fetches, 3 intersecting -> 3 fetches) plus the
// lifecycle: one observer per element, teardown disconnects without starting a
// load, and environments without IntersectionObserver keep the eager path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = { currentServer: null, currentChannel: null };

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

class FakeObserver {
    static instances = [];
    constructor(callback, options) {
        this.callback = callback;
        this.options = options || {};
        this.targets = [];
        this.disconnects = 0;
        FakeObserver.instances.push(this);
    }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnects += 1; }
    intersect(isIntersecting = true) {
        this.callback([{ isIntersecting, target: this.targets[0] }]);
    }
}

function reset() {
    FakeObserver.instances = [];
    MessageParser._mediaRetryTimers = new Map();
    MessageParser._mediaVisibilityObservers = new Map();
    document.body.innerHTML = '';
    delete globalThis.IntersectionObserver;
    window.PlexiAPI = undefined;
}

function mountMedia(id) {
    const el = document.createElement('img');
    el.id = id;
    el.className = 'attachment-preview loading';
    document.body.appendChild(el);
    return el;
}

function stubFetch(calls) {
    window.PlexiAPI = {
        fetchMediaSecure: async (url) => {
            calls.push(url);
            return { url: `blob:media-${calls.length}` };
        },
    };
}

test('buffered offscreen media fetches nothing until it intersects', async (t) => {
    reset();
    globalThis.IntersectionObserver = FakeObserver;
    const calls = [];
    stubFetch(calls);

    const BUFFERED = 20;
    for (let i = 0; i < BUFFERED; i += 1) {
        mountMedia(`lazy-${i}`);
        MessageParser.loadSecureMedia(`lazy-${i}`, `https://cdn.example/${i}.png`, 'img');
    }

    assert.equal(FakeObserver.instances.length, BUFFERED, 'one observer per attachment');
    assert.equal(FakeObserver.instances[0].options.rootMargin, MessageParser.MEDIA_LAZY_ROOT_MARGIN);
    assert.equal(calls.length, 0, `${BUFFERED} buffered attachments => 0 eager fetches`);

    FakeObserver.instances[0].intersect(false);
    await flush();
    assert.equal(calls.length, 0, 'a non-intersecting entry starts nothing');

    for (let i = 0; i < 3; i += 1) FakeObserver.instances[i].intersect(true);
    await flush();
    t.diagnostic(`${BUFFERED} buffered attachments: 0 fetches before intersect, ${calls.length} after 3 intersect`);
    assert.equal(calls.length, 3, 'only the 3 visible attachments fetch');
    assert.equal(document.getElementById('lazy-0').getAttribute('src'), 'blob:media-1');
    assert.equal(document.getElementById('lazy-0').classList.contains('loading'), false);
    assert.equal(MessageParser._mediaVisibilityObservers.size, BUFFERED - 3);
    assert.equal(FakeObserver.instances[0].disconnects, 1, 'observer released after firing');
});

test('repeat calls while waiting keep a single observer and one fetch', async () => {
    reset();
    globalThis.IntersectionObserver = FakeObserver;
    const calls = [];
    stubFetch(calls);
    mountMedia('lazy-repeat');

    MessageParser.loadSecureMedia('lazy-repeat', 'https://cdn.example/r.png', 'img');
    MessageParser.loadSecureMedia('lazy-repeat', 'https://cdn.example/r.png', 'img');
    assert.equal(FakeObserver.instances.length, 1, 'no duplicate observer for the same id');
    assert.equal(MessageParser._mediaVisibilityObservers.size, 1);

    FakeObserver.instances[0].intersect(true);
    await flush();
    assert.equal(calls.length, 1);
});

test('teardown disconnects pending observers and a late callback starts nothing', async () => {
    reset();
    globalThis.IntersectionObserver = FakeObserver;
    const calls = [];
    stubFetch(calls);
    mountMedia('lazy-teardown');

    MessageParser.loadSecureMedia('lazy-teardown', 'https://cdn.example/t.png', 'img');
    const observer = FakeObserver.instances[0];
    assert.equal(MessageParser._mediaVisibilityObservers.size, 1);

    MessageParser._cancelMediaRetryTimers();
    assert.equal(MessageParser._mediaVisibilityObservers.size, 0, 'observer map cleared');
    assert.equal(observer.disconnects, 1, 'observer disconnected');

    // A callback already queued by the browser can still be delivered.
    observer.intersect(true);
    await flush();
    assert.equal(calls.length, 0, 'a cancelled observer never starts the fetch');
});

test('without IntersectionObserver the load runs eagerly as before', async () => {
    reset();
    const calls = [];
    stubFetch(calls);
    const el = mountMedia('lazy-fallback');

    await MessageParser.loadSecureMedia('lazy-fallback', 'https://cdn.example/f.png', 'img');
    assert.equal(calls.length, 1, 'fallback keeps the old immediate behaviour');
    assert.equal(el.getAttribute('src'), 'blob:media-1');
});
