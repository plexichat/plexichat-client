// U8: the API docs reference must tell developers how to authenticate before
// it lists endpoints. These are scalar/boolean assertions over the doc source:
// no DOM, no deep-diff (run under scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DOC = fileURLToPath(new URL('../../docs/api_reference.md', import.meta.url));
const doc = readFileSync(DOC, 'utf8');

const authAt = doc.indexOf('## Authentication');
const bearerAt = doc.indexOf('Authorization: Bearer');
const accessHeaderAt = doc.indexOf('X-API-Access-Token');
const exampleAt = doc.indexOf('X-API-Access-Token: <api-access-token>');
const firstEndpointListAt = doc.indexOf('## Health and version');
const tokenSourceAt = doc.indexOf('/admin/security/access-tokens');

test('API reference has an Authentication section', () => {
    assert.equal(authAt >= 0, true);
});

test('auth guidance names the real headers and shows an example', () => {
    assert.equal(bearerAt >= 0, true, 'bearer header must be documented');
    assert.equal(accessHeaderAt >= 0, true, 'X-API-Access-Token header must be documented');
    assert.equal(exampleAt >= 0, true, 'a concrete header example must be shown');
});

test('auth guidance links to where a token is created', () => {
    assert.equal(tokenSourceAt >= 0, true);
});

test('auth guidance appears before the endpoint list', () => {
    assert.equal(firstEndpointListAt >= 0, true);
    assert.equal(authAt < firstEndpointListAt, true);
    assert.equal(accessHeaderAt < firstEndpointListAt, true);
});
