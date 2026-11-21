// StickerPicker resolved a clicked sticker by walking every pack and every
// sticker (`String(s.id) === String(clickedId)`) on each click — O(total
// stickers) work, repeated for every selection, on server-controlled data.
// The picker now builds a per-data-set id index on render and looks the click
// up in O(1). This file pins three things: the index is equivalent to the old
// scan (including first-duplicate-wins order), it actually removes the
// repeated O(n) id reads, and it can never hand back a stale/other-user sticker.
// Rendering still runs the statically imported escapers in full.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { buildStickerIndex, StickerPicker } = await import('../../src/js/ui/pickers.js');

/** Exact pre-fix lookup, kept as the reference/“before” implementation. */
function lookupBefore(allPacks, stickerId) {
    let sticker = null;
    for (const pack of allPacks) {
        const match = (pack.stickers || []).find(s => String(s.id) === String(stickerId));
        if (match) { sticker = match; break; }
    }
    return sticker;
}

function makePacks(packCount, perPack, onIdRead = null) {
    const packs = [];
    for (let p = 0; p < packCount; p += 1) {
        const stickers = [];
        for (let s = 0; s < perPack; s += 1) {
            const id = `s${p}-${s}`;
            const sticker = {
                name: `sticker ${p}-${s}`,
                url: `https://cdn.example/${p}/${s}.png`,
            };
            if (onIdRead) {
                Object.defineProperty(sticker, 'id', {
                    enumerable: true,
                    get() { onIdRead(); return id; },
                });
            } else {
                sticker.id = id;
            }
            stickers.push(sticker);
        }
        packs.push({ id: `pack${p}`, name: `Pack ${p}`, stickers });
    }
    return packs;
}

test('index is equivalent to the old full scan, including first-duplicate-wins', () => {
    const packs = [
        { id: 'a', name: 'A', stickers: [{ id: 1, name: 'one', url: 'u1' }, { id: '2', name: 'two', url: 'u2' }] },
        { id: 'b', name: 'B', stickers: [{ id: '2', name: 'duplicate', url: 'u3' }, { id: 3, name: 'three', url: 'u4' }] },
        { id: 'c', name: 'C', stickers: null },
    ];
    const index = buildStickerIndex(packs);
    assert.ok(index instanceof Map, 'an index Map was built');

    for (const id of ['1', '2', '3', '999']) {
        assert.equal(index.get(id) ?? null, lookupBefore(packs, id), `same result as the old scan for ${id}`);
    }
    assert.equal(index.get('2').name, 'two', 'first pack with the id wins, as .find() did');
    assert.equal(index.size, 3, 'each distinct id is indexed once');
    assert.equal(buildStickerIndex(null).size, 0, 'non-array input yields an empty index');
});

test('repeated lookups no longer re-read every sticker id', () => {
    let idReads = 0;
    const packs = makePacks(40, 60, () => { idReads += 1; });
    const total = 40 * 60;
    const index = buildStickerIndex(packs);
    assert.equal(idReads, total, 'building the index reads each of the 2400 ids exactly once');

    // Worst case for the old scan: a sticker at the end of each pack.
    const ids = Array.from({ length: 200 }, (_, i) => `s${i % 40}-59`);

    idReads = 0;
    let foundBefore = 0;
    for (const id of ids) if (lookupBefore(packs, id)) foundBefore += 1;
    const beforeReads = idReads;

    idReads = 0;
    let foundAfter = 0;
    for (const id of ids) if (index.get(String(id))) foundAfter += 1;
    const afterReads = idReads;

    assert.equal(foundBefore, ids.length, 'reference scan found every id (non-vacuous)');
    assert.equal(foundAfter, ids.length, 'index found every id too');
    assert.ok(beforeReads >= ids.length * 20, 'old path really scanned many ids per lookup');
    assert.equal(afterReads, 0, 'indexed lookups touch zero sticker ids');
    assert.ok(afterReads * 20 < beforeReads, 'index removes the repeated O(n) scan');

    // Wall-clock before/after on plain objects (getter overhead excluded).
    const plain = makePacks(40, 60);
    const plainIndex = buildStickerIndex(plain);
    const hot = Array.from({ length: 2000 }, (_, i) => `s${i % 40}-59`);
    let sink = 0;
    const t0 = process.hrtime.bigint();
    for (const id of hot) if (lookupBefore(plain, id)) sink += 1;
    const t1 = process.hrtime.bigint();
    for (const id of hot) if (plainIndex.get(String(id))) sink += 1;
    const t2 = process.hrtime.bigint();
    assert.equal(sink, hot.length * 2, 'both paths resolved every benchmark lookup');
    console.log(
        `sticker lookup (2400 stickers, ${hot.length} lookups): ` +
        `before=${Number((t1 - t0) / 1000000n)}ms after=${Number((t2 - t1) / 1000000n)}ms`
    );
});

test('index is rebuilt on render and guarded against a swap without one', () => {
    const packA = [{ id: 'pa', name: 'A', stickers: [{ id: 'x', name: 'fromA', url: 'https://cdn.example/a.png' }] }];
    const packB = [{ id: 'pb', name: 'B', stickers: [{ id: 'y', name: 'fromB', url: 'https://cdn.example/b.png' }] }];

    StickerPicker.serverPacks = packA;
    StickerPicker._render();
    assert.equal(StickerPicker._stickerById('x')?.name, 'fromA', 'index reflects the rendered data');

    // Simulate another user's packs arriving without a render pass.
    StickerPicker.serverPacks = packB;
    assert.equal(StickerPicker._stickerById('x'), null, 'no stale sticker from the previous user');
    assert.equal(StickerPicker._stickerById('y')?.name, 'fromB', 'new user sticker resolves immediately');

    StickerPicker.serverPacks = packA;
    StickerPicker._render();
    assert.equal(StickerPicker._stickerById('y'), null, 'render rebuild drops the previous index');
    assert.equal(StickerPicker._stickerById('x')?.name, 'fromA');
});

test('click resolves via the index while escaping stays untouched', () => {
    document.body.innerHTML =
        '<div id="sticker-picker" class="emoji-picker hidden">' +
          '<div class="emoji-picker-header"><div class="emoji-picker-tabs" id="sticker-pack-tabs"></div></div>' +
          '<div id="sticker-grid" class="emoji-grid"></div>' +
        '</div>';
    // No escape bridges installed: renderers must use their static imports.
    delete window.escapeHtml;
    delete window.escapeAttribute;
    delete window.sanitizeUrl;

    StickerPicker.init();
    const payload = '<img src=x onerror="globalThis.__pwned=1">';
    const packs = [{
        id: 'p1',
        name: payload,
        stickers: [{ id: 's1', name: payload, url: 'https://cdn.example/s.png' }],
    }];
    StickerPicker.serverPacks = packs;
    StickerPicker.currentPackId = 'p1';
    StickerPicker._render();

    const grid = document.getElementById('sticker-grid');
    assert.ok(grid.querySelector('.sticker-item'), 'sticker item rendered');
    assert.equal(grid.querySelector('[onerror]'), null, 'no injected event handler attribute');
    assert.equal(grid.querySelectorAll('img').length, 1, 'only the intended thumbnail is an element');
    assert.match(grid.innerHTML, /&lt;img/, 'payload angle bracket is entity-encoded');
    assert.equal(globalThis.__pwned, undefined, 'no script executed');

    let received = null;
    let indexCalls = 0;
    const realLookup = StickerPicker._stickerById;
    StickerPicker._stickerById = function (...args) {
        indexCalls += 1;
        return realLookup.apply(this, args);
    };
    StickerPicker.callback = (sticker) => { received = sticker; };
    try {
        grid.querySelector('.sticker-item').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    } finally {
        StickerPicker._stickerById = realLookup;
        StickerPicker.hide();
    }
    assert.ok(indexCalls >= 1, 'click resolved through the index, not a fresh full scan');
    assert.ok(received, 'click invoked the callback');
    assert.equal(received, packs[0].stickers[0], 'full sticker object delivered through the index');
});
