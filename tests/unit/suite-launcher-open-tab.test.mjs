import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    addOpenInNewTab,
    buildCardUrl,
} = await import('../../src/js/suite/launcher/open-tab.js');

test('buildCardUrl reuses the shared suite hash and stays absolute', () => {
    const location = { origin: 'https://chat.example', pathname: '/suite', search: '' };
    const url = buildCardUrl({
        appId: 'plexistash',
        itemId: 'a:1',
        location,
        hashBuilder: ({ appId, objectId }) => `#app=${appId}&item=${objectId}`,
    });
    assert.equal(url, 'https://chat.example/suite#app=plexistash&item=a:1');
    assert.equal(buildCardUrl({ appId: 'plexistash', itemId: '', location }), '');
});

test('addOpenInNewTab creates a safe new-tab anchor and stops propagation', () => {
    const card = window.document.createElement('article');
    let propagated = false;
    card.addEventListener('click', () => { propagated = true; });
    const anchor = addOpenInNewTab(card, {
        url: 'https://chat.example/suite#app=plexistash&item=7',
        title: 'Roadmap',
    });
    assert.equal(anchor.tagName, 'A');
    assert.equal(anchor.target, '_blank');
    assert.equal(anchor.rel, 'noopener noreferrer');
    assert.match(anchor.getAttribute('aria-label'), /Roadmap in a new tab/);
    assert.equal(anchor.querySelector('i.ph-arrow-square-out') !== null, true);
    anchor.click();
    assert.equal(propagated, false);
    assert.equal(addOpenInNewTab(card, { url: '' }), null);
});
