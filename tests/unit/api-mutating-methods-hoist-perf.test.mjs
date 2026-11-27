// Scalar regression for the api/core.js mutation-verb hoist. request() rebuilt
// the identical ["POST","PUT","PATCH","DELETE"] array on every call (and
// requestWithProgress() rebuilt a second copy). The frozen module-level array
// is built once; these tests pin its identity/content and the unchanged header
// decision. No DOM deep-diff and no timing assertion.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal window stub: core.js only reads location while gating fetch targets.
globalThis.window = {
  location: {
    origin: 'https://app.example',
    href: 'https://app.example/',
    pathname: '/',
  },
};

const { MUTATING_METHODS, request } = await import('../../src/js/api/core.js');

function okResponse() {
  return { status: 204, headers: { get: () => null }, json: async () => ({}) };
}

test('mutation verbs are one frozen array, not rebuilt per request', () => {
  assert.equal(Object.isFrozen(MUTATING_METHODS), true);
  assert.equal(Array.isArray(MUTATING_METHODS), true);
  assert.equal(MUTATING_METHODS.length, 4);
  for (const verb of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(MUTATING_METHODS.includes(verb), true, verb);
  }
  for (const verb of ['GET', 'HEAD', 'OPTIONS', 'post', '']) {
    assert.equal(MUTATING_METHODS.includes(verb), false, verb);
  }
  assert.throws(() => MUTATING_METHODS.push('GET'), TypeError,
    'the shared verb list must be immutable to callers');
  assert.equal(MUTATING_METHODS.length, 4);
});

test('request() keeps exact X-Plexichat-Request header semantics across many calls', async () => {
  let captured = null;
  globalThis.fetch = async (_url, options) => {
    captured = options;
    return okResponse();
  };

  const cases = [
    ['POST', '1'], ['PUT', '1'], ['PATCH', '1'], ['DELETE', '1'],
    ['GET', undefined], ['HEAD', undefined], ['OPTIONS', undefined],
  ];
  for (let i = 0; i < 40; i += 1) {
    for (const [verb, expected] of cases) {
      captured = null;
      const result = await request(verb, '/perf-mutation-verbs', verb === 'GET' ? null : { n: i }, false);
      assert.equal(result.success, true, `${verb} result`);
      assert.equal(captured.headers['X-Plexichat-Request'], expected, `${verb} header`);
      assert.equal(captured.method, verb, `${verb} method forwarded unchanged`);
    }
  }
});
