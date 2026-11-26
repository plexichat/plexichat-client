// Deep-linked Stash workspace mount dedup: two components (the domain-home
// loader and the workspace collection picker) issue the same credentialed
// GET /suite/stash/collections (useCache=false) in one mount. The calls are
// sequential, so the coalesced in-flight GET layer does not dedup them; without
// the config memo both hit the network. Assertions count real loads only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { clearConfigCache, resetConfigStats, configStats } from '../../src/js/api/config-dedup.js';
import { state } from '../../src/js/api/state.js';
import {
    getStashCollectionsDeduped,
    stashCollectionsScope,
} from '../../src/js/api/stash.js';

const COLLECTIONS = { collections: [{ id: 1, name: 'Work' }, { id: 2, name: 'Personal' }] };

function countingLoad(payload = COLLECTIONS) {
    const counter = { calls: 0 };
    counter.fn = async () => {
        counter.calls += 1;
        return payload;
    };
    return counter;
}

function fresh(token = 'token-AAA') {
    clearConfigCache();
    resetConfigStats();
    state.baseUrl = 'https://chat.example/api/v1';
    state.token = token;
    state.accessToken = null;
}

test('two view-mount callers of the collections GET share one real request', async () => {
    fresh();
    const loader = countingLoad();
    // Call 1: domain-view loadDomainHome() populating state.stashCollections.
    const home = await getStashCollectionsDeduped({ load: loader.fn });
    // Call 2: mountStashWorkspace() -> populateCollections() filling the picker.
    const picker = await getStashCollectionsDeduped({ load: loader.fn });
    assert.equal(loader.calls, 1, 'one network GET for both mount components');
    assert.equal(configStats.fetches, 1);
    assert.ok(configStats.hits >= 1, 'second mount caller is a memo hit');
    assert.equal(home, COLLECTIONS);
    assert.equal(picker, COLLECTIONS);
});

test('concurrent mount callers coalesce to a single in-flight load', async () => {
    fresh();
    const loader = countingLoad();
    const results = await Promise.all(
        Array.from({ length: 8 }, () => getStashCollectionsDeduped({ load: loader.fn })),
    );
    assert.equal(loader.calls, 1, 'one winner for the whole burst');
    assert.ok(results.every((r) => r === COLLECTIONS));
});

test('scope isolates server and credential; raw token never enters the key', async () => {
    fresh('super-secret-token-AAA');
    const loader = countingLoad();
    const scope = stashCollectionsScope('');
    assert.equal(scope.includes('super-secret-token-AAA'), false, 'raw token is not in the key');
    await getStashCollectionsDeduped({ serverId: '', load: loader.fn });
    await getStashCollectionsDeduped({ serverId: 42, load: loader.fn });
    assert.equal(loader.calls, 2, 'different server id is a different config entry');
    state.token = 'super-secret-token-BBB';
    await getStashCollectionsDeduped({ serverId: '', load: loader.fn });
    assert.equal(loader.calls, 3, 'different credential never reuses another user entry');
});

test('error responses are not memoized and reach the caller', async () => {
    fresh();
    const errorResult = { error: { code: 403, message: 'forbidden' } };
    const loader = countingLoad(errorResult);
    const first = await getStashCollectionsDeduped({ load: loader.fn });
    const second = await getStashCollectionsDeduped({ load: loader.fn });
    assert.equal(first, errorResult);
    assert.equal(second, errorResult);
    assert.equal(loader.calls, 2, 'a failed GET is retried rather than cached');
});
