// Regression: server-controlled artifact types must not be usable as bare
// lookup keys into icon/app maps.
//
// `artifacts.js` looked up `TYPE_META[type]` with a bare property access. The
// type arrives from the server (`artifact.artifact_type` /
// `message.artifact_type`), so inherited keys (`__proto__`, `constructor`,
// `toString`) — or any key a prototype-pollution gadget plants on
// Object.prototype — resolve to an arbitrary object instead of falling back to
// the inert "Other" metadata. That object's `.icon` was interpolated RAW into
// several `innerHTML` sinks (artifact cards, group headers, detail modal,
// inline message cards), so a polluted `{ icon: 'x"><img onerror=…>' }` became
// a live element. `suiteAppForType` had the same inherited-key problem for the
// deep-link action's `data-*` attributes.
//
// Both lookups are now own-key only, and every icon interpolation is escaped.
// The pollution below is real and the payload is a genuine attribute breakout,
// so the tests cannot pass vacuously.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const clientRoot = new URL('../../src/js/', import.meta.url);
const source = fs.readFileSync(new URL('artifacts.js', clientRoot), 'utf8');

const PAYLOAD = 'x"><img src=x onerror="window.__pwned=1">';
const POLLUTED_KEY = '__artifactTypeInheritTest__';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

function pollutionValue() {
    return { icon: PAYLOAD, label: 'Poisoned', plural: 'Poisoned' };
}

function inlineCardFor(type) {
    return ArtifactsPane.renderInlineArtifactCard({
        id: 'm1',
        artifact_id: 'a1',
        artifact_type: type,
        artifact_title: 'hello',
        metadata: { artifact_id: 'a1' },
    });
}

test('the artifact type and Suite app lookups are own-key only', () => {
    assert.ok(
        /Object\.prototype\.hasOwnProperty\.call\(\s*TYPE_META\s*,\s*type\s*\)/.test(source),
        'typeMeta must restrict TYPE_META lookup to own keys',
    );
    assert.ok(
        /Object\.prototype\.hasOwnProperty\.call\(\s*SUITE_APP_BY_TYPE\s*,\s*type\s*\)/.test(source),
        'suiteAppForType must restrict SUITE_APP_BY_TYPE lookup to own keys',
    );
    assert.ok(
        !/TYPE_META\s*\[\s*type\s*\]\s*\|\|/.test(source),
        'the bare `TYPE_META[type] || ...` fallback must be gone',
    );
    assert.ok(
        !/SUITE_APP_BY_TYPE\s*\[\s*type\s*\]\s*\|\|/.test(source),
        'the bare `SUITE_APP_BY_TYPE[type] || ...` fallback must be gone',
    );
});

test('a polluted inherited artifact type cannot inject markup into cards or inline cards', async () => {
    Object.defineProperty(Object.prototype, POLLUTED_KEY, {
        value: pollutionValue(), configurable: true, enumerable: false, writable: true,
    });
    document.body.innerHTML = '<div id="artifacts-list"></div>';
    window.PlexiAPI = {
        request: async () => ({}),
        getArtifacts: async () => ({
            items: [{ id: 'a1', artifact_type: POLLUTED_KEY, title: 'hello' }],
        }),
    };

    try {
        // Non-vacuity: the prototype key is really inherited by the (own-key
        // free) TYPE_META object, and the payload really is a breakout string.
        assert.equal(Object.prototype.hasOwnProperty.call({ __proto__: null }, POLLUTED_KEY), false);
        assert.equal(POLLUTED_KEY in {}, true, 'the key is reachable as an inherited property');
        assert.ok(PAYLOAD.includes('"><img'), 'payload is a genuine attribute breakout');

        await ArtifactsPane.refresh();

        const list = document.getElementById('artifacts-list');
        const cards = String(list.innerHTML);
        assert.equal(list.querySelector('img'), null, 'no live img element was injected into the card');
        assert.equal(list.querySelector('[onerror]'), null, 'no injected handler attribute survived');
        assert.ok(!cards.includes(PAYLOAD), 'the raw payload is absent from card markup');
        assert.ok(/class="ph ph-cube"/.test(cards), 'unknown type degrades to the inert "Other" icon');

        // The inline message-card path returns markup that is later placed in
        // the transcript; it must be clean too.
        const inline = inlineCardFor(POLLUTED_KEY);
        assert.ok(!inline.includes(PAYLOAD), 'no raw payload in the inline card markup');
        assert.ok(/class="ph ph-cube"/.test(inline), 'inline card also uses the fallback icon');

        // The deep-link action must not be derived from a polluted value.
        assert.equal(ArtifactsPane.suiteAppForType(POLLUTED_KEY), null,
            'an inherited/polluted type must not produce a Suite action');
        assert.ok(!inline.includes('data-suite-app='), 'no deep-link action rendered for the polluted type');
    } finally {
        delete Object.prototype[POLLUTED_KEY];
        window.__pwned = undefined;
    }
});

test('well-known inherited keys fall back instead of leaking builtins', () => {
    for (const key of ['__proto__', 'constructor', 'toString', 'valueOf']) {
        const inline = inlineCardFor(key);
        assert.ok(/class="ph ph-cube"/.test(inline), `${key} should use the fallback icon`);
        assert.ok(!inline.includes('[object Object]'), `${key} must not leak Object.prototype`);
        assert.ok(!inline.includes('native code'), `${key} must not leak a builtin function`);
        assert.equal(ArtifactsPane.suiteAppForType(key), null,
            `${key} must not produce a Suite action`);
    }
});

test('known artifact types still render their trusted icons and actions', () => {
    const whiteboard = inlineCardFor('whiteboard');
    assert.ok(/class="ph ph-chalkboard"/.test(whiteboard), 'known type keeps its trusted icon');
    assert.ok(/data-suite-app="plexiboard"/.test(whiteboard), 'known type keeps its Suite action');

    const upload = inlineCardFor('upload');
    assert.ok(/class="ph ph-upload-simple"/.test(upload), 'another known type keeps its icon');
    assert.equal(ArtifactsPane.suiteAppForType('plexiscribe').id, 'plexiscribe',
        'a known type still maps to its Suite app');
});
