// Federated Join/request ids arrive from remote instances over WebSocket and
// used to be interpolated raw into API URL paths. An id containing `../`,
// `?` or `#` could rewrite the request path, turning an Approve/Reject/Break
// click into a credentialed request to an unrelated endpoint (confused-deputy
// CSRF). Every federated id must be encoded as a single path segment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const requests = [];
globalThis.PlexiAPI = {
    async request(url, options) {
        requests.push({ url, options });
        return {};
    },
};
globalThis.confirm = () => true;
window.confirm = () => true;
globalThis.alert = () => {};

await import('../../src/js/join.js');
const PlexiJoin = window.PlexiJoin;
// init() kicks off an async /Join/list; let it settle so it cannot pollute a
// captured request below.
await new Promise((resolve) => { setImmediate(resolve); });

// A hostile id tries to escape the /Join/<id>/... path and land on the
// session-revocation endpoint. encodeURIComponent turns each `/` into %2F,
// so the URL parser can no longer normalize the traversal.
const HOSTILE_ID = '../../../auth/sessions/revoke-all?x=';

function lastActionUrl(suffix) {
    const match = requests.filter((r) => r.url.endsWith(suffix)).pop();
    assert.ok(match, `no request captured for ${suffix}`);
    return match.url;
}

test('approveRequest keeps a hostile request id inside its path segment', async () => {
    requests.length = 0;
    await PlexiJoin.approveRequest(HOSTILE_ID);
    const url = lastActionUrl('/approve');
    assert.equal(url.includes('/auth/sessions/revoke-all'), false, url);
    assert.equal(url.includes('../'), false, url);
    assert.equal(url, '/Join/%2E%2E%2F%2E%2E%2F%2E%2E%2Fauth%2Fsessions%2Frevoke-all%3Fx=/approve');
});

test('rejectRequest keeps a hostile request id inside its path segment', async () => {
    requests.length = 0;
    await PlexiJoin.rejectRequest(HOSTILE_ID);
    const url = lastActionUrl('/reject');
    assert.equal(url.includes('/auth/sessions/revoke-all'), false, url);
    assert.equal(url.includes('../'), false, url);
    assert.equal(url, '/Join/%2E%2E%2F%2E%2E%2F%2E%2E%2Fauth%2Fsessions%2Frevoke-all%3Fx=/reject');
});

test('breakJoin keeps a hostile join id inside its path segment', async () => {
    requests.length = 0;
    await PlexiJoin.breakJoin(HOSTILE_ID);
    const url = lastActionUrl('/break');
    assert.equal(url.includes('/auth/sessions/revoke-all'), false, url);
    assert.equal(url.includes('../'), false, url);
    assert.equal(url, '/Join/%2E%2E%2F%2E%2E%2F%2E%2E%2Fauth%2Fsessions%2Frevoke-all%3Fx=/break');
});

test('sendJoinMessage keeps a hostile join id inside its path segment', async () => {
    requests.length = 0;
    await PlexiJoin.sendJoinMessage(HOSTILE_ID, 'chan', 'hi');
    const url = lastActionUrl('/message');
    assert.equal(url.includes('/auth/sessions/revoke-all'), false, url);
    assert.equal(url.includes('../'), false, url);
    assert.equal(url, '/Join/%2E%2E%2F%2E%2E%2F%2E%2E%2Fauth%2Fsessions%2Frevoke-all%3Fx=/message');
});

test('legitimate ids are unchanged in the request path', async () => {
    requests.length = 0;
    await PlexiJoin.rejectRequest('123456789');
    assert.equal(lastActionUrl('/reject'), '/Join/123456789/reject');
});
