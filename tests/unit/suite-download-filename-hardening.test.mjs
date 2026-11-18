/**
 * Regression: browser download names in PlexiSuite are app data — a shared
 * Stash item title, a workbook title, or a filename returned by an export
 * endpoint. They used to reach `a.download` verbatim, carrying `../../`
 * segments, absolute/Windows paths, NUL/control characters and over-long
 * names. Every suite download sink must reduce the name to one safe basename.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { MAX_DOWNLOAD_FILENAME_LENGTH, safeDownloadFilename } = await import(
    '../../src/js/suite/shared/download-filename.js'
);
const { downloadBlob } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/export-dialog.js'
);

test('safeDownloadFilename strips directory and traversal segments', () => {
    assert.equal(safeDownloadFilename('../../etc/passwd'), 'passwd');
    assert.equal(safeDownloadFilename('..\\..\\windows\\system32\\evil.dll'), 'evil.dll');
    assert.equal(safeDownloadFilename('/absolute/path/report.csv'), 'report.csv');
    assert.equal(safeDownloadFilename('~/.ssh/id_rsa'), 'id_rsa');
    assert.equal(safeDownloadFilename('folder\\nested\\file.xlsx'), 'file.xlsx');
});

test('safeDownloadFilename neutralizes control chars, metacharacters and over-long names', () => {
    assert.equal(safeDownloadFilename('a\u0000b'), 'ab');
    assert.equal(safeDownloadFilename('re<po>rt?.txt'), 're_po_rt_.txt');
    assert.equal(safeDownloadFilename('line\nbreak'), 'linebreak');
    const long = safeDownloadFilename('x'.repeat(MAX_DOWNLOAD_FILENAME_LENGTH + 100));
    assert.equal(long.length, MAX_DOWNLOAD_FILENAME_LENGTH);
});

test('empty and traversal-only names fall back to a safe default', () => {
    assert.equal(safeDownloadFilename('', 'download'), 'download');
    assert.equal(safeDownloadFilename(null, 'download'), 'download');
    assert.equal(safeDownloadFilename('..', 'download'), 'download');
    assert.equal(safeDownloadFilename('.', 'download'), 'download');
    assert.equal(safeDownloadFilename('//', 'download'), 'download');
});

test('downloadBlob sanitizes the filename before assigning a.download', () => {
    const anchors = [];
    const fakeDoc = {
        createElement(tag) {
            assert.equal(tag, 'a');
            const anchor = {
                href: '',
                download: '',
                click() { anchors.push(this); },
                remove() {},
            };
            return anchor;
        },
        body: { appendChild() {}, },
    };
    const savedCreate = globalThis.URL.createObjectURL;
    const savedRevoke = globalThis.URL.revokeObjectURL;
    globalThis.URL.createObjectURL = () => 'blob:test';
    globalThis.URL.revokeObjectURL = () => {};
    try {
        downloadBlob(new Blob(['x']), '../../etc/passwd', fakeDoc);
        assert.equal(anchors.length, 1);
        assert.equal(anchors[0].download, 'passwd');
    } finally {
        globalThis.URL.createObjectURL = savedCreate;
        globalThis.URL.revokeObjectURL = savedRevoke;
    }
});

test('every direct suite download sink routes through safeDownloadFilename', () => {
    const root = new URL('../../src/js/suite/', import.meta.url);
    const files = [
        'apps/plexistash/viewer.js',
        'apps/plexisum/workspace/io.js',
        'apps/plexisum/local-viewer/persistence.js',
    ];
    for (const file of files) {
        const source = fs.readFileSync(new URL(file, root), 'utf8');
        assert.match(source, /safeDownloadFilename/, `${file} must import the sanitizer`);
        const assignments = source.match(/anchor\.download\s*=\s*[^\n]+/g) || [];
        assert.ok(assignments.length > 0, `${file} should contain a download assignment`);
        for (const assignment of assignments) {
            assert.match(assignment, /safeDownloadFilename/, `${file} has an unsanitized sink: ${assignment}`);
        }
    }
});
