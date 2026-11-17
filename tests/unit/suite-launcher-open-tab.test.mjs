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

test('addOpenInNewTab refuses unsafe navigation targets', () => {
    const card = document.createElement('article');
    const hostile = [
        'javascript:window.__pwned = 1',
        'data:text/html,<svg onload=alert(1)>',
        'file:///etc/passwd',
        'vbscript:msgbox(1)',
    ];
    for (const url of hostile) {
        assert.equal(addOpenInNewTab(card, { url, title: 'hostile' }), null, url);
    }
    assert.equal(card.children.length, 0, 'no anchor mounted for an unsafe target');
    assert.equal(addOpenInNewTab(card, { url: 'https://chat.example/suite#app=plexistash' }) !== null, true);
});

test('buildCardUrl falls back to an inert hash for a hostile location origin', () => {
    const url = buildCardUrl({
        appId: 'plexistash',
        itemId: '7',
        location: { origin: 'ftp://evil.test', pathname: '/suite', search: '' },
        hashBuilder: () => '#app=plexistash&item=7',
    });
    assert.equal(url, '#app=plexistash&item=7');
});
