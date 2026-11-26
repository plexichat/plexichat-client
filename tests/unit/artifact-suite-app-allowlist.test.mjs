// Regression: openArtifactInSuite drives a navigation sink from `appId`, which
// is read back from a data-suite-app DOM attribute on inline artifact cards.
// An injected or mismatched attribute must not route the launcher to an
// arbitrary app id; only ids the renderer itself emits may be used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

test('openArtifactInSuite rejects app ids outside the renderer allowlist', () => {
    window.location.hash = '';
    for (const bad of ['evil-app', 'javascript:alert(1)', 'plexiscribe/../../evil', 'constructor']) {
        ArtifactsPane.openArtifactInSuite(bad, '42');
        assert.equal(window.location.hash, '', `${bad} must not navigate`);
    }
});

test('openArtifactInSuite still routes known artifact app ids', () => {
    window.location.hash = '';
    ArtifactsPane.openArtifactInSuite('plexiscribe', '42');
    assert.match(window.location.hash, /#app=plexiscribe/);
    assert.match(window.location.hash, /artifact=42/);

    window.location.hash = '';
    ArtifactsPane.openArtifactInSuite('plexiboard', '99');
    assert.match(window.location.hash, /#app=plexiboard/);
});
