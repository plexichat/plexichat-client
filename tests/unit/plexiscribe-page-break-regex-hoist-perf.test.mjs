// Scalar regression for the PlexiScribe page-break regex hoist.
// countPages() runs on every status-bar tick (updateStatusBar ->
// updatePageCount -> countPages). Its /g page-break matcher was rebuilt per
// call; it is now one lazily built shared expression whose lastIndex is reset
// on access. Build counts, identity, flags and page counts only -- no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';

const layout = await import('../../src/js/plexiscribe/page-layout.js');

const WITH_BREAKS = '<p>A</p><div data-page-break="true"></div><p>B</p><div style="page-break-before: always"></div><p>C</p>';
const OPTS = { pageSize: 'A4', orientation: 'portrait', margins: 20 };

test('page-break regex is built once across many page-count ticks', () => {
    layout.clearPageBreakRegex();
    assert.equal(layout.pageBreakRegexStats.builds, 0);
    const first = layout.getPageBreakRegex();
    assert.equal(layout.pageBreakRegexStats.builds, 1);
    assert.equal(first.global, true);
    assert.equal(first.ignoreCase, true);
    assert.equal(first.lastIndex, 0);

    for (let i = 0; i < 2000; i += 1) {
        const withBreaks = i % 2 === 1;
        assert.equal(
            layout.countPages(withBreaks ? WITH_BREAKS : '<p>Hi</p>', OPTS),
            withBreaks ? 3 : 1,
        );
    }
    assert.equal(layout.pageBreakRegexStats.builds, 1,
        '2000 countPages calls must not rebuild the /g matcher');
    assert.equal(Object.is(layout.getPageBreakRegex(), first), true,
        'exact same matcher instance is reused');
    assert.equal(first.lastIndex, 0, 'no exec state leaks from repeated splits');
});

test('shared matcher resets lastIndex and keeps both break forms working', () => {
    layout.clearPageBreakRegex();
    assert.equal(layout.countPages(WITH_BREAKS, OPTS), 3);
    const re = layout.getPageBreakRegex();
    assert.ok(re.exec(WITH_BREAKS), 'shared regex still matches marker text');
    assert.notEqual(re.lastIndex, 0, 'direct exec advances lastIndex');
    assert.equal(layout.countPages(WITH_BREAKS, OPTS), 3,
        'countPages is unaffected by a dirty lastIndex');
    assert.equal(re.lastIndex, 0, 'getter reset the shared regex before the split');
    assert.equal(layout.countPages('<p>Plain</p>', OPTS), 1);
    assert.equal(layout.pageBreakRegexStats.builds, 1);
    layout.clearPageBreakRegex();
    assert.equal(layout.pageBreakRegexStats.builds, 0);
});
