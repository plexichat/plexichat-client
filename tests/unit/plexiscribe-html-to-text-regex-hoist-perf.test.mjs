// Scalar regression for the PlexiScribe htmlToText regex-bundle hoist.
// htmlToText() runs once per page segment on every status-bar tick
// (updateStatusBar -> updatePageCount -> countPages -> estimateSegmentPages).
// Its three /g matchers used to be rebuilt per call; they are now one lazily
// built shared bundle whose lastIndex is reset on access. Build counts,
// identity, flags, lastIndex and plain string outputs only -- no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';

const layout = await import('../../src/js/plexiscribe/page-layout.js');

const SAMPLES = [
    '<p>Hello&nbsp;&nbsp;world</p>',
    '<div data-page-break="true"></div><p>A  B</p>',
    'plain   text',
    '',
    null,
];

test('htmlToText regex bundle is built once across many page-count passes', () => {
    layout.clearHtmlTextRegexes();
    assert.equal(layout.htmlTextRegexStats.builds, 0);
    const first = layout.getHtmlTextRegexes();
    assert.equal(layout.htmlTextRegexStats.builds, 1);
    assert.equal(first.tags.global, true);
    assert.equal(first.nbsp.global, true);
    assert.equal(first.nbsp.ignoreCase, true);
    assert.equal(first.whitespace.global, true);
    assert.equal(first.tags.lastIndex, 0);
    assert.equal(first.nbsp.lastIndex, 0);
    assert.equal(first.whitespace.lastIndex, 0);

    for (let i = 0; i < 2000; i += 1) {
        assert.equal(typeof layout.htmlToText(SAMPLES[i % SAMPLES.length]), 'string');
    }
    assert.equal(layout.htmlTextRegexStats.builds, 1,
        '2000 htmlToText calls must not rebuild the /g bundle');
    assert.equal(Object.is(layout.getHtmlTextRegexes(), first), true,
        'exact same bundle instance is reused');
    assert.equal(first.tags.lastIndex, 0);
    assert.equal(first.nbsp.lastIndex, 0);
    assert.equal(first.whitespace.lastIndex, 0);
});

test('shared bundle preserves htmlToText output and resets dirty lastIndex', () => {
    layout.clearHtmlTextRegexes();
    assert.equal(layout.htmlToText('<p>Hello&nbsp;&nbsp;world</p>'), 'Hello world');
    assert.equal(layout.htmlToText('<b>A</b>  <i>B</i>'), 'A B');
    assert.equal(layout.htmlToText(null), '');
    const re = layout.getHtmlTextRegexes();
    assert.ok(re.tags.exec('<p>x</p>'), 'shared tag regex still matches');
    assert.notEqual(re.tags.lastIndex, 0, 'direct exec advances lastIndex');
    assert.equal(layout.htmlToText('<p>Hello&nbsp;&nbsp;world</p>'), 'Hello world',
        'htmlToText is unaffected by a dirty lastIndex');
    assert.equal(re.tags.lastIndex, 0, 'getter reset the shared regex before replace');
    assert.equal(layout.htmlTextRegexStats.builds, 1);
    layout.clearHtmlTextRegexes();
    assert.equal(layout.htmlTextRegexStats.builds, 0);
});

test('countPages still counts pages with the shared htmlToText bundle', () => {
    layout.clearHtmlTextRegexes();
    const opts = { pageSize: 'A4', orientation: 'portrait', margins: 20 };
    assert.equal(layout.countPages('<p>Hi</p>', opts), 1);
    const withBreaks = '<p>A</p><div data-page-break="true"></div><p>B</p>';
    assert.equal(layout.countPages(withBreaks, opts), 2);
    assert.equal(layout.htmlTextRegexStats.builds, 1);
});
