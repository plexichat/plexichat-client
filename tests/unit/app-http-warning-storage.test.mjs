import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The HTTP-warning dismiss helpers called themselves, so the stack overflow
// was swallowed by their own catch. They now use guarded sessionStorage.

function shim(name) {
    const source = fs.readFileSync(
        new URL('../../src/js/app/connection.js', import.meta.url),
        'utf8',
    );
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `${name} is present`);
    const end = source.indexOf('\n}', start);
    return source.slice(start, end);
}

test('the session preference uses guarded sessionStorage', () => {
    assert.match(shim('readSession'), /try\s*\{[\s\S]*?sessionStorage\.getItem\(key\)[\s\S]*?\}\s*catch/);
    assert.match(shim('writeSession'), /try\s*\{[\s\S]*?sessionStorage\.setItem\(key, String\(value\)\)[\s\S]*?\}\s*catch/);
});

test('neither helper calls itself', () => {
    assert.doesNotMatch(shim('readSession'), /return readSession\(key\)/);
    assert.doesNotMatch(shim('writeSession'), /^\s*writeSession\(key, value\)\s*;/m);
});
