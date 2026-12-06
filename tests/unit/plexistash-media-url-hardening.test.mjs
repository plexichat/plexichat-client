import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { safeMediaUrl, safeAvatarUrl } = await import(
    '../../src/js/suite/apps/plexistash/media-url.js'
);
const { createThumbnailResolver } = await import(
    '../../src/js/suite/apps/plexistash/stash-home.js'
);
const { renderStashItemPreview } = await import(
    '../../src/js/suite/apps/plexistash/preview.js'
);
const { safeUploadFilename, safeUploadRelativePath } = await import(
    '../../src/js/suite/apps/plexistash/upload-path.js'
);

function ticketDeps(mediaUrl) {
    return {
        createTicket: async () => ({ ticket: 't1' }),
        redeemTicket: async () => ({ media_url: mediaUrl }),
    };
}

test('safeMediaUrl only admits http(s) URLs', () => {
    const good = safeMediaUrl('https://cdn.example/media/1.png');
    assert.match(good, /^https:\/\/cdn\.example\/media\/1\.png$/);
    assert.match(safeMediaUrl('/media/relative.png'), /^https?:\/\//);

    for (const evil of [
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'data:image/svg+xml,<svg onload=alert(1)>',
        'vbscript:msgbox(1)',
        'blob:https://example.com/uuid',
        'file:///etc/passwd',
    ]) {
        assert.equal(safeMediaUrl(evil), null, `must reject ${evil}`);
    }
    assert.equal(safeMediaUrl(null), null);
    assert.equal(safeMediaUrl(''), null);
});

test('safeAvatarUrl rejects active/schemed data URLs but keeps raster data', () => {
    assert.equal(safeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4='), null);
    assert.equal(safeAvatarUrl('data:text/html;base64,PHNjcmlwdD4='), null);
    assert.equal(safeAvatarUrl('javascript:alert(1)'), null);
    const raster = 'data:image/png;base64,AAAA';
    assert.equal(safeAvatarUrl(raster), raster);
    assert.match(safeAvatarUrl('https://cdn.example/a.png'), /^https:/);
});

test('thumbnail resolver drops a non-http(s) redeemed media URL', async () => {
    const bad = createThumbnailResolver(ticketDeps('javascript:alert(1)'));
    assert.equal(await bad(7), null, 'javascript: URL must never be cached/returned');

    const svg = createThumbnailResolver(ticketDeps('data:image/svg+xml,<svg onload=alert(1)>'));
    assert.equal(await svg(8), null, 'data: URL must never be cached/returned');

    const good = createThumbnailResolver(ticketDeps('https://cdn.example/t1.png'));
    assert.equal(await good(9), 'https://cdn.example/t1.png');
});

test('image preview refuses a non-http(s) redeemed media URL', async () => {
    const item = { id: 7, item_type: 'file', title: 'x.png', metadata: { content_type: 'image/png' } };
    assert.equal(await renderStashItemPreview(item, ticketDeps('javascript:alert(1)')), null);
    assert.equal(await renderStashItemPreview(item, ticketDeps('data:text/html,<script>x</script>')), null);

    const node = await renderStashItemPreview(item, ticketDeps('https://cdn.example/t1.png'));
    assert.ok(node, 'safe URL still renders a preview');
    assert.equal(node.tagName, 'IMG');
    assert.match(node.src, /^https:\/\/cdn\.example\/t1\.png$/);
});

test('upload names strip path separators and traversal segments', () => {
    assert.equal(safeUploadFilename('report.txt'), 'report.txt');
    assert.equal(safeUploadFilename('../../etc/passwd'), 'passwd');
    assert.equal(safeUploadFilename('..\\..\\windows\\system32\\evil.txt'), 'evil.txt');
    assert.equal(safeUploadFilename('..'), 'file');
    assert.equal(safeUploadFilename('../'), 'file');
    assert.equal(safeUploadFilename('dir/\u0000bad\u001f.txt'), 'bad.txt');

    assert.equal(safeUploadRelativePath('Docs\\Sub\\file.md'), 'Docs/Sub/file.md');
    assert.equal(safeUploadRelativePath('Docs/../../secret.txt'), 'Docs/secret.txt');
    assert.equal(safeUploadRelativePath('a/./b/../c.txt'), 'a/b/c.txt');
    assert.equal(safeUploadRelativePath('../../'), '');
});

test('upload loop sanitizes file names before building the payload', () => {
    const source = readFileSync(
        new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /const file = sanitizeUploadNames\(rawFile\)/);
    assert.match(source, /title: file\.webkitRelativePath \|\| file\.name/);
    assert.match(source, /filename: file\.name/);
});

test('workspace download and avatar sinks use the URL guards', () => {
    const source = readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /import \{ safeAvatarUrl \} from '\.\/media-url\.js'/);
    assert.equal(
        (source.match(/const mediaUrl = safeHttpUrl\(redeemed\.media_url/g) || []).length,
        2,
        'both download paths validate the redeemed media URL',
    );
    assert.match(source, /const avatarUrl = safeAvatarUrl\(grant\.avatar_url\)/);
    assert.equal(
        /data:image\\\//.test(source),
        false,
        'the permissive data:image avatar regex must be gone',
    );
});
