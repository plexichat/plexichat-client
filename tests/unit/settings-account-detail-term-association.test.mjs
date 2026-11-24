// Accessibility regression: Settings > Account renders each detail as a bare
// <label> followed by a value <span>. The label has no `for` (a <span> is not
// labelable anyway) and the value has no `aria-labelledby`, so a screen reader
// announces the two strings as unrelated text: the user hears "Username"
// and later a value, with no way to know which term the value belongs to.
//
// The fix links the value to its label with aria-labelledby (equivalent to a
// dl/dt/dd term/definition association) without changing the row's layout.
// Assertions are scalar/boolean only; no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS_HTML = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

const rows = [...SETTINGS_HTML.matchAll(/<div class="detail-row">([\s\S]*?)<\/div>/g)].map(
    (match) => match[1],
);

const EXPECTED_TERMS = ['Username', 'Email', 'User ID'];

test('account detail rows carry a programmatic term/value association', () => {
    assert.equal(rows.length, EXPECTED_TERMS.length, 'all account detail rows are present');

    for (const [index, row] of rows.entries()) {
        const label = row.match(/<label\b([^>]*)>([\s\S]*?)<\/label>/);
        assert.ok(label, `row ${index}: a visible term/label is present`);
        assert.equal(label[2].trim(), EXPECTED_TERMS[index], `row ${index}: expected term`);

        const labelId = label[1].match(/\bid="([^"]+)"/)?.[1];
        assert.ok(labelId, `row ${index}: the term has an id the value can reference`);

        const value = row.match(/<span\b([^>]*)>/);
        assert.ok(value, `row ${index}: a value span is present`);

        const labelledBy = value[1].match(/\baria-labelledby="([^"]+)"/)?.[1];
        assert.ok(labelledBy, `row ${index}: the value declares aria-labelledby`);
        assert.equal(labelledBy, labelId, `row ${index}: the value is labelled by its own term`);
    }
});
