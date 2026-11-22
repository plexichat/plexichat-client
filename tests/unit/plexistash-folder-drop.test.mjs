import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { collectDroppedFiles } = await import('../../src/js/suite/apps/plexistash/upload.js');

function fileEntry(name) {
    return {
        name,
        isFile: true,
        isDirectory: false,
        file: (resolve) => resolve(new window.File(['bytes'], name)),
    };
}

function dirEntry(name, children) {
    let delivered = false;
    return {
        name,
        isFile: false,
        isDirectory: true,
        createReader: () => ({
            readEntries: (resolve) => {
                if (!delivered) {
                    delivered = true;
                    resolve(children);
                } else {
                    resolve([]);
                }
            },
        }),
    };
}

function transfer(...entries) {
    return {
        files: [],
        items: entries.map((entry) => ({
            kind: 'file',
            webkitGetAsEntry: () => entry,
        })),
    };
}

test('collectDroppedFiles walks nested folders and preserves relative paths', async () => {
    const tree = dirEntry('Photos', [
        dirEntry('2026', [fileEntry('a.jpg'), fileEntry('b.jpg')]),
        fileEntry('cover.png'),
    ]);
    const files = await collectDroppedFiles(transfer(tree));
    assert.equal(files.length, 3);
    const paths = files.map((file) => file.webkitRelativePath).sort();
    assert.deepEqual(paths, ['Photos/2026/a.jpg', 'Photos/2026/b.jpg', 'Photos/cover.png']);
    assert.ok(files.every((file) => ['a.jpg', 'b.jpg', 'cover.png'].includes(file.name)));
});

test('collectDroppedFiles handles multiple top-level entries and flat files', async () => {
    const files = await collectDroppedFiles(transfer(fileEntry('one.txt'), dirEntry('Docs', [fileEntry('two.md')])));
    assert.equal(files.length, 2);
    assert.equal(files[0].name, 'one.txt');
    assert.equal(files[0].webkitRelativePath, undefined, 'top-level files keep their plain name');
    assert.equal(files[1].webkitRelativePath, 'Docs/two.md');
});

test('collectDroppedFiles falls back to dataTransfer.files without the entry API', async () => {
    const plain = [new window.File(['a'], 'a.txt'), new window.File(['b'], 'b.txt')];
    assert.deepEqual(await collectDroppedFiles({ files: plain }), plain);
    assert.deepEqual(await collectDroppedFiles({}), []);
});

test('folder drops are wired into the dropzone and upload titles', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /void collectDroppedFiles\(transfer\)/);
    assert.match(source, /Drop files or folders to upload to Stash/);
    assert.match(source, /title: file\.webkitRelativePath \|\| file\.name/);
});
