import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SOURCE = new URL('../../scripts/trend-publish.cjs', import.meta.url);
const { render } = require('../../scripts/trend-publish.cjs');

/**
 * Scalar/attribute-only probe over the generated HTML report: every <table>
 * tag must expose an accessible name via aria-label, aria-labelledby, or
 * <caption>. No DOM deep-diffing.
 */
function everyTableIsNamed(html) {
    const tags = html.match(/<table\b[^>]*>/gi) || [];
    if (tags.length === 0) return false;
    const hasCaption = /<caption\b/i.test(html);
    return tags.every((tag) => {
        const label = /aria-label\s*=\s*"([^"]*)"/i.exec(tag);
        const labelledBy = /aria-labelledby\s*=\s*"([^"]*)"/i.exec(tag);
        return Boolean(
            (label && label[1].trim()) ||
            (labelledBy && labelledBy[1].trim()) ||
            hasCaption,
        );
    });
}

function renderReport(entries) {
    const dir = mkdtempSync(join(tmpdir(), 'trend-a11y-'));
    const history = join(dir, 'ci-metrics.jsonl');
    const out = join(dir, 'index.html');
    writeFileSync(history, entries.map((entry) => JSON.stringify(entry)).join('\n'));
    render(history, out, 5, 'group/project', 'https://ci.example');
    return readFileSync(out, 'utf8');
}

const RUN = {
    job: 'unit',
    pipeline_id: '123',
    ref: 'main',
    timestamp: '2026-01-01T00:00:00Z',
    total_seconds: 12.3,
    worst_test_seconds: 4.2,
    worst_test: 'slow test',
    test_count: 10,
    slow_count: 1,
    ceiling_seconds: 5,
};

test('trend report data tables expose an accessible name', async () => {
    const source = await readFile(SOURCE, 'utf8');
    assert.doesNotMatch(
        source,
        /<table>/,
        'generated table markup must not emit a bare <table> with no accessible name',
    );

    const populated = renderReport([RUN]);
    const tags = populated.match(/<table\b[^>]*>/gi) || [];
    assert.ok(tags.length >= 1, 'a populated report must render a data table');
    assert.ok(
        everyTableIsNamed(populated),
        'each trend data table must expose an accessible name (aria-label, aria-labelledby, or caption)',
    );
    assert.ok(
        /aria-label="unit test duration history"/.test(populated),
        'the table accessible name must identify its job',
    );

    const empty = renderReport([]);
    assert.ok(
        (empty.match(/<table\b[^>]*>/gi) || []).length >= 1,
        'the no-data report must still render a table',
    );
    assert.ok(
        everyTableIsNamed(empty),
        'the no-data table must expose an accessible name too',
    );
});
