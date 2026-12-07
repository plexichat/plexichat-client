/**
 * Regression: PlexiScribe's mail-merge "apply" path substituted CSV/JSON record
 * values straight into `editor.innerHTML`:
 *
 *     var merged = mergeAll(editor.innerHTML, rows, 200);
 *     editor.innerHTML = merged.map((html) => '<div>' + html + '</div>')...
 *
 * `applyRecord()` returned raw field values, so a record such as
 * `<img src=x onerror=...>` became a LIVE element in the document. Once the
 * merged document was saved/synced, that was stored XSS for every viewer.
 * The same data source is also used by the plain-text Preview, which appends
 * via createTextNode — that path must keep literal characters literal.
 *
 * The fix makes applyRecord() HTML-escape substituted values by default (fail
 * closed) via the immutable static escaper, and gives the inert-text preview an
 * explicit opt-out. Own-property lookup also keeps inherited names such as
 * `__proto__`/`constructor` from being substituted.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.NodeFilter = window.NodeFilter;
window.getSelection = () => ({
    rangeCount: 0,
    removeAllRanges() {},
    addRange() {},
    getRangeAt() { return {}; },
});
window.showToast = () => {};

// Pin the escape-bridge attack: a clobbered window.escapeHtml bridge must not
// be consulted by the static escaper used for the substitution.
window.escapeHtml = (value) => String(value);

const { applyRecord, mergeAll, parseCsv } =
    await import('../../src/js/plexiscribe/merge.js');
const { openMailMergePopover } =
    await import('../../src/js/plexiscribe/toolbar/popovers.js');

const XSS = '<img src=x onerror="window.__pwned=1">';

test('non-vacuous: the mutable bridge is clobbered to identity', () => {
    assert.equal(window.escapeHtml(XSS), XSS,
        'the bridge must be an identity function for this test to be meaningful');
});

test('applyRecord escapes substituted values by default (fail closed)', () => {
    const out = applyRecord('<p>Hi {{Name}}</p>', { Name: XSS });
    assert.equal(out.includes(XSS), false, 'raw payload must not survive');
    assert.equal(out.includes('&lt;img'), true, 'angle bracket is entity-encoded');
    assert.equal(out.includes('&quot;'), true, 'quote is entity-encoded');

    // The escaped string is inert when written into an HTML sink.
    const holder = document.createElement('div');
    holder.innerHTML = out;
    assert.equal(holder.querySelector('img'), null, 'no live element injected');
    assert.equal(holder.textContent.includes('<img'), true,
        'payload kept as literal text');
});

test('mergeAll escapes values with a clobbered window.escapeHtml bridge', () => {
    const [out] = mergeAll('<p>{{Name}}</p>', [{ Name: XSS }], 1);
    assert.equal(out.includes(XSS), false,
        'static escaper does not delegate to the mutable bridge');
    assert.equal(out.includes('&lt;img'), true);
});

test('inherited/prototype field names resolve to empty, not Object.prototype', () => {
    const out = applyRecord('{{__proto__}}|{{constructor}}|{{toString}}', {});
    assert.equal(out, '||', 'no inherited value may be substituted');
});

test('preview opt-out preserves literal text for inert text nodes', () => {
    const out = mergeAll('Hello {{Name}}', [{ Name: XSS }], 1,
        { escapeValues: false });
    assert.equal(out[0], `Hello ${XSS}`,
        'the text-only preview still shows the literal characters');
});

test('mail-merge apply writes inert text, never a live element (DOM path)', () => {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<p>Hello {{Name}}</p>';
    document.body.appendChild(editor);
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);

    openMailMergePopover(anchor, editor);
    const textarea = document.querySelector('.plexiscribe-mailmerge-input');
    assert.ok(textarea, 'mail-merge textarea rendered');
    const rows = parseCsv(`Name\n${XSS}`);
    assert.equal(rows.length, 1, 'CSV data source parsed');

    textarea.value = `Name\n${XSS}`;
    const applyBtn = [...document.querySelectorAll(
        '.plexiscribe-mailmerge-actions button',
    )].find((b) => b.textContent.includes('Insert'));
    assert.ok(applyBtn, 'Insert merged results button rendered');
    applyBtn.click();

    assert.equal(editor.querySelectorAll('img').length, 0,
        'no live img element injected into the editor');
    assert.equal(editor.innerHTML.includes(XSS), false,
        'raw markup is not present in the editor HTML');
    assert.equal(editor.textContent.includes('<img'), true,
        'payload survives as visible literal text');
});
