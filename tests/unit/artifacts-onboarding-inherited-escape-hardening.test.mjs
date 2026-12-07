// Regression: two server-controlled render paths escaped through untrusted
// lookups instead of the canonical, statically imported helpers.
//
// 1. artifacts.js used `window.escapeHtml` when present. That bridge is a
//    writable global installed by ui/index.js; a page script, DOM-clobbering
//    gadget or load-order race can replace it with an identity function, which
//    turns every artifact title/summary/metadata field (server-controlled) into
//    live HTML in `renderInlineArtifactCard()`'s innerHTML string.
// 2. features/onboarding.js selected a developer-authored icon with a bare
//    `presetIcons[preset.key]` lookup. `preset.key` is server-controlled, so an
//    inherited key (`__proto__`, `constructor`, or anything a prototype-
//    pollution gadget planted on Object.prototype) resolved to an arbitrary
//    value that was interpolated as live markup.
//
// Both paths now use own-key/static lookups. The bridge is deliberately
// clobbered with an identity function below so the tests cannot pass vacuously.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Identity functions: if either renderer still read the bridge, the payload
// would be interpolated raw and the assertions below would fail.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
globalThis.escapeHtml = identity;
globalThis.escapeAttribute = identity;

const { ArtifactsPane } = await import('../../src/js/artifacts.js');
const { showOnboardingPresets } = await import('../../src/js/features/onboarding.js');

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

test('artifact inline cards escape server titles even with a clobbered bridge', () => {
    assert.equal(window.escapeHtml(PAYLOAD), PAYLOAD, 'bridge is identity (non-vacuous)');

    const html = ArtifactsPane.renderInlineArtifactCard({
        id: 'm1',
        artifact_id: 'a" onmouseover="alert(1)',
        artifact_type: 'upload',
        artifact_title: PAYLOAD,
        content: PAYLOAD,
        metadata: { artifact_id: 'a" onmouseover="alert(1)' },
    });

    assert.ok(html, 'a card is rendered');
    assert.ok(!html.includes('<img'), 'the title payload must not become an element');
    assert.ok(html.includes('&lt;img'), 'the payload is entity-encoded');
    assert.ok(!html.includes('onmouseover="alert(1)"'), 'the attribute breakout is encoded');
    assert.match(html, /class="message-artifact-title">/);
});

test('onboarding preset icons are selected by own key only', async () => {
    const INHERITED_KEY = '__inheritedIconTest__';
    document.body.innerHTML = '<div id="modal-root"></div>';
    globalThis.PlexiAPI = {
        async listOnboardingPresets() {
            return {
                presets: [
                    { key: INHERITED_KEY, name: 'Poisoned', description: 'x' },
                    { key: 'community', name: 'Community', description: 'y' },
                ],
            };
        },
    };
    Object.defineProperty(Object.prototype, INHERITED_KEY, {
        value: PAYLOAD, configurable: true, enumerable: false, writable: true,
    });

    try {
        await showOnboardingPresets('srv-1');
        const grid = document.getElementById('onboarding-presets-grid');
        assert.ok(grid, 'preset grid rendered');
        const html = String(grid.innerHTML);

        assert.ok(!html.includes('<img'), 'inherited icon value must not become live markup');
        assert.ok(!html.includes(PAYLOAD), 'no raw payload anywhere in the grid');
        const cards = [...grid.querySelectorAll('.feature-preset-card')];
        assert.equal(cards.length, 2, 'both presets rendered');
        assert.ok(cards[0].querySelector('.feature-preset-icon i.ph-target'),
            'a polluted/unknown key falls back to the default glyph');
        assert.ok(cards[1].querySelector('.feature-preset-icon i.ph-users'),
            'a known key still gets its trusted icon');
    } finally {
        delete Object.prototype[INHERITED_KEY];
    }
});
