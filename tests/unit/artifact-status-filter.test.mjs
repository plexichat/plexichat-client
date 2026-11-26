import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const artifactsApi = fs.readFileSync(
    new URL('../../src/js/api/artifacts.js', import.meta.url),
    'utf8',
);

// M3: the server list route (src/api/routes/artifacts.py) filters on
// `status_filter` only. The client previously serialized the filter key as
// `status`, which FastAPI silently ignored — the filter looked active but
// returned the unfiltered list. The client must send `status_filter`.

test('getArtifacts maps the filter to status_filter, never the ignored status key', () => {
    assert.match(artifactsApi, /status_filter: "status_filter"/);
    assert.doesNotMatch(artifactsApi, /status: "status"/);
});

test('getArtifacts JSDoc documents the status_filter parameter', () => {
    assert.match(artifactsApi, /\[filters\.status_filter\]/);
});