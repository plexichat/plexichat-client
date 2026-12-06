import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(
    new URL('../../src/js/app/lifecycle.js', import.meta.url),
    'utf8',
);

test('route parts are decoded through a throw-safe helper', () => {
    assert.match(source, /function decodeRoutePart\(value\)[\s\S]{0,260}?decodeURIComponent\(value\)/);
    assert.match(source, /function decodeRoutePart\(value\)[\s\S]{0,260}?catch\s*\{/);
    assert.doesNotMatch(source, /decodeURIComponent\(serverChannelMatch\[1\]\)/);
    assert.doesNotMatch(source, /decodeURIComponent\(dmMatch\[1\]\)/);
});

test('URL params used for network calls are length-bounded', () => {
    assert.match(source, /function boundedParam\(value\)[\s\S]{0,180}?MAX_DEEP_LINK_VALUE_LENGTH/);
    assert.match(source, /const addFriendId = boundedParam\(urlParams\.get\("add_friend"\)\);/);
    assert.match(source, /const inviteCode = boundedParam\(urlParams\.get\("invite"\)\);/);
});
