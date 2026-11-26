import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ARTIFACT_APP_MANIFESTS,
    artifactAppIds,
    artifactAppManifest,
} from '../../src/js/suite/apps/artifact-apps.js';

test('artifactAppIds returns the three artifact-domain apps', () => {
    assert.deepEqual(artifactAppIds(), ['plexiscribe', 'plexiscript', 'plexiboard']);
});

test('each manifest carries onboarding + feature data', () => {
    for (const id of artifactAppIds()) {
        const m = artifactAppManifest(id);
        assert.ok(m, `manifest exists for ${id}`);
        assert.ok(m.label && m.tagline && m.createLabel);
        assert.ok(Array.isArray(m.features) && m.features.length > 0);
        assert.ok(Array.isArray(m.onboardingSteps) && m.onboardingSteps.length > 0);
        assert.ok(m.artifactType);
    }
});

test('manifest artifact types map to the legacy artifact_type', () => {
    assert.equal(ARTIFACT_APP_MANIFESTS.plexiscribe.artifactType, 'plexiscribe');
    assert.equal(ARTIFACT_APP_MANIFESTS.plexiscript.artifactType, 'plexiscript');
    assert.equal(ARTIFACT_APP_MANIFESTS.plexiboard.artifactType, 'whiteboard');
});

test('artifactAppManifest returns null for unknown apps', () => {
    assert.equal(artifactAppManifest('nope'), null);
});
