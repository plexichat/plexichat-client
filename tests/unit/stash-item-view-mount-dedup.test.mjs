// Deep-linked Stash ITEM mount dedup: two components (the domain-workspace
// loader and the workspace's authoritative item re-fetch) issue the same
// credentialed GET /suite/stash/items/:id (useCache=false) in one mount. The
// calls are sequential, so the coalesced in-flight GET layer does not dedup
// them; without the scoped memo both hit the network. Assertions count real
// loads only. Refresh-after-mutation callers keep using the raw getter.

import test from 'node:test';
import assert from 'node:assert/strict';
import { clearConfigCache, resetConfigStats, configStats } from '../../src/js/api/config-dedup.js';
import { state } from '../../src/js/api/state.js';
import {
    getStashItemDeduped,
    stashItemScope,
} from '../../src/js/api/stash.js';

const ITEM = { id: 7, title: 'Report.txt', media_object_id: 'media-1' };

function countingLoad(payload = ITEM) {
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

test('two view-mount callers of the item GET share one real request', async () => {
    fresh();
    const loader = countingLoad();
    const fromLoader = await getStashItemDeduped({ itemId: 7, load: loader.fn });
    const fromWorkspace = await getStashItemDeduped({ itemId: 7, load: loader.fn });
    assert.equal(loader.calls, 1, 'one network GET for both mount components');
    assert.equal(configStats.fetches, 1);
    assert.ok(configStats.hits >= 1, 'second mount caller is a memo hit');
    assert.equal(fromLoader, ITEM);
    assert.equal(fromWorkspace, ITEM);
});

test('concurrent mount callers coalesce to a single in-flight load', async () => {
    fresh();
    const loader = countingLoad();
    const results = await Promise.all(
        Array.from({ length: 8 }, () => getStashItemDeduped({ itemId: 7, load: loader.fn })),
    );
    assert.equal(loader.calls, 1, 'one winner for the whole burst');
    assert.ok(results.every((r) => r === ITEM));
});

test('scope isolates item id and credential; raw token never enters the key', async () => {
    fresh('super-secret-token-AAA');
    const loader = countingLoad();
    const scope = stashItemScope(7);
    assert.equal(scope.includes('super-secret-token-AAA'), false, 'raw token is not in the key');
    await getStashItemDeduped({ itemId: 7, load: loader.fn });
    await getStashItemDeduped({ itemId: 8, load: loader.fn });
    assert.equal(loader.calls, 2, 'different item id is a different config entry');
    state.token = 'super-secret-token-BBB';
    await getStashItemDeduped({ itemId: 7, load: loader.fn });
    assert.equal(loader.calls, 3, 'different credential never reuses another user entry');
});

test('error responses are not memoized and reach the caller', async () => {
    fresh();
    const errorResult = { error: { code: 403, message: 'forbidden' } };
    const loader = countingLoad(errorResult);
    const first = await getStashItemDeduped({ itemId: 7, load: loader.fn });
    const second = await getStashItemDeduped({ itemId: 7, load: loader.fn });
    assert.equal(first, errorResult);
    assert.equal(second, errorResult);
    assert.equal(loader.calls, 2, 'a failed GET is retried rather than cached');
});
