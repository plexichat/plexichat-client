/**
 * Universal-suite home adapter for PlexiBoard: SuiteHomeItem mapping,
 * recent/pinned/shared grouping, and registry-driven capability gating.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const {
    BOARD_APP_ID,
    BOARD_ARTIFACT_TYPE,
    boardHomeCapability,
    boardToSuiteHomeItem,
    buildBoardHomeSections,
    canQuickCreateBoard,
} = await import('../../src/js/suite/home/board-home.adapter.js');

const {
    availableCreateScopes,
    appSupportsArtifact,
    resolveAppCapability,
} = await import('../../src/js/suite/registry/capability.js');

const BOARDS = [
    { id: 11, title: 'Alpha', updated_at: '2026-02-01', pinned: true, shared: true, owner_id: 4 },
    { id: 12, title: 'Beta', updated_at: '2026-02-05', owner_id: 4 },
    { id: 13, title: 'Gamma', updated_at: '2025-02-01', is_shared: true },
    { title: 'No id' },
];

test('boardToSuiteHomeItem maps the shared contract and drops invalid rows', () => {
    assert.equal(boardToSuiteHomeItem(null), null);
    const item = boardToSuiteHomeItem(BOARDS[0]);
    assert.equal(item.id, '11');
    assert.equal(item.appId, BOARD_APP_ID);
    assert.equal(item.artifactType, BOARD_ARTIFACT_TYPE);
    assert.equal(item.title, 'Alpha');
    assert.equal(item.ownerId, '4');
    assert.equal(item.pinned, true);
    assert.equal(item.shared, true);
});

test('buildBoardHomeSections groups items and sorts each section newest-first', () => {
    const sections = buildBoardHomeSections(BOARDS);
    assert.equal(sections.recent.length, 3);
    assert.deepEqual(sections.recent.map((item) => item.title), ['Beta', 'Alpha', 'Gamma']);
    assert.deepEqual(sections.pinned.map((item) => item.id), ['11']);
    assert.deepEqual(sections.shared.map((item) => item.id), ['11', '13']);
});

test('registry capability resolution and quick-create gating agree', () => {
    const allowed = { availability: 'available', state: 'available' };
    const resolved = resolveAppCapability('plexiboard', allowed);
    assert.equal(resolved.feature, 'artifacts_whiteboard');
    assert.equal(resolved.allowed, true);
    assert.equal(resolved.reason, null);
    assert.equal(boardHomeCapability(allowed).allowed, true);
    assert.equal(canQuickCreateBoard(allowed, ['conversation', 'server']), true);

    const blocked = resolveAppCapability('plexiboard', { flags: { artifacts_whiteboard: false }, message: 'Disabled by admin' });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, 'Disabled by admin');
    assert.equal(canQuickCreateBoard({ flags: { artifacts_whiteboard: false } }), false);
});

test('create scopes are bounded by the manifest and artifact lookup works', () => {
    assert.deepEqual(availableCreateScopes('plexiboard', { allowed: true }, ['personal', 'conversation']), ['conversation']);
    assert.deepEqual(availableCreateScopes('plexiboard', { allowed: false }, ['conversation']), []);
    assert.deepEqual(availableCreateScopes('missing-app', { allowed: true }), []);
    assert.equal(appSupportsArtifact('plexiboard', 'whiteboard'), true);
    assert.equal(appSupportsArtifact('plexiboard', 'stash'), false);
});
