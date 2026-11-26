import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const SOURCE = new URL('../../src/js/plexiscribe/toolbar/actions.js', import.meta.url);

// Scalar/attribute probe only: the ribbon "Insert table" action generates an
// HTML data table, which must expose an accessible name and scoped headers.
test('ribbon insert-table markup exposes an accessible name and scoped headers', async () => {
    const source = await readFile(SOURCE, 'utf8');

    assert.ok(
        source.includes('<table aria-label="Inserted table"'),
        'generated table must expose an accessible name',
    );
    assert.ok(
        source.includes('<th scope="col">Header</th>'),
        'generated header cells must declare scope="col"',
    );
    assert.doesNotMatch(
        source,
        /<th>Header<\/th>/,
        'generated header cells must not omit scope',
    );
});

// Scalar exit-code check: the generated markup string must be valid JavaScript.
test('ribbon actions module parses as valid JavaScript', () => {
    execFileSync(process.execPath, ['--check', SOURCE.pathname], { stdio: 'pipe' });
});
