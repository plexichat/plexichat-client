import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { buildPrintDocument } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-data.js');

/**
 * Scalar/boolean-only probe over the generated print markup: every <table> tag
 * must carry an accessible name via aria-label, aria-labelledby, or <caption>.
 * No DOM deep-diffing.
 */
function everyPrintTableIsNamed(html) {
    const tags = html.match(/<table\b[^>]*>/g) || [];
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

/** Every header cell must exist and carry scope="col". Scalar/regex only. */
function headerCellsAreScoped(html) {
    const tags = html.match(/<th\b[^>]*>/g) || [];
    return tags.length > 0 && tags.every((tag) => /\bscope\s*=\s*"col"/i.test(tag));
}

test('print table has an accessible name', () => {
    const html = buildPrintDocument({
        title: 'Report',
        header: 'Quarterly report',
        pages: [
            { rows: [['h1', 'h2'], ['a', 'b']] },
            { rows: [['h1', 'h2'], ['c', 'd']] },
        ],
    });

    assert.equal(
        (html.match(/<table\b[^>]*>/g) || []).length,
        2,
        'the print document renders one table per page',
    );
    assert.ok(
        everyPrintTableIsNamed(html),
        'each print table must expose an accessible name (aria-label, aria-labelledby, or caption)',
    );
    assert.equal(
        (html.match(/<th\b[^>]*>/g) || []).length,
        4,
        'each print table must mark its two header cells as <th>',
    );
    assert.ok(
        headerCellsAreScoped(html),
        'every print table header cell must declare scope="col"',
    );
});
