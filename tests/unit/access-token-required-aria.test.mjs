// WCAG 3.3.2 / 4.1.2 regression: the conditional "Access Token" field on the
// login and registration forms is required by the server (capability
// access_token_required) and says so in a visible hint ("Required by this
// server"), but the control carried neither a native `required` attribute nor
// aria-required="true". Screen-reader users were never told it was mandatory.
// Scalar/attribute source assertions only -- no DOM instantiation/diffing
// (see scripts/run-node-test.mjs for why that is unsafe here). These fail on
// the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const FILES = [
    ['login', new URL('../../src/index.html', import.meta.url)],
    ['registration', new URL('../../src/register.html', import.meta.url)],
];

function accessTokenGroup(src) {
    const group = src.match(/<div\b[^>]*\bid="access-token-group"[^>]*>[\s\S]*?<\/div>/i);
    return group ? group[0] : '';
}

function accessTokenInput(group) {
    const m = group.match(/<input\b[^>]*\bid="access-token"[^>]*>/i);
    return m ? m[0] : '';
}

for (const [name, url] of FILES) {
    test(`${name} access-token field is visibly marked as required`, () => {
        const src = readFileSync(url, 'utf8');
        const group = accessTokenGroup(src);
        assert.ok(group, `expected #access-token-group in the ${name} form`);
        assert.match(group, /Required by this server/i,
            'the field is shown as required in a visible hint');
    });

    test(`${name} access-token field exposes requiredness to assistive tech`, () => {
        const src = readFileSync(url, 'utf8');
        const input = accessTokenInput(accessTokenGroup(src));
        assert.ok(input, `expected #access-token input in the ${name} form`);
        assert.match(input, /\baria-required\s*=\s*"true"/i,
            'a visually-required field must carry aria-required="true"');
        assert.match(input, /\bautocomplete="off"/i,
            'the existing autocomplete="off" must be preserved');
    });
}
