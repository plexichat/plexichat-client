import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeExportedHtml } from "../../src/js/plexiscribe/export-sanitize.js";

test("strips script/iframe/object/embed/style/link/meta/form tags", () => {
    const out = sanitizeExportedHtml(
        '<p>hi</p><script>alert(1)</script><iframe src="x"></iframe><object data="y"></object><embed src="z"><style>body{}</style><link rel="x"><meta http-equiv="refresh">',
    );
    assert.ok(!out.includes("<script"), "script removed");
    assert.ok(!out.includes("iframe"), "iframe removed");
    assert.ok(!out.includes("<object"), "object removed");
    assert.ok(!out.includes("embed"), "embed removed");
    assert.ok(!out.includes("<style"), "style removed");
    assert.ok(!out.includes("<link"), "link removed");
    assert.ok(!out.includes("<meta"), "meta removed");
    assert.ok(out.includes("hi"), "plain content kept");
});

test("strips on* event-handler attributes", () => {
    const out = sanitizeExportedHtml('<img src="x.png" onerror="alert(1)"><a href="/ok" onclick="evil()">link</a>');
    assert.ok(!out.includes("onerror"), "onerror removed");
    assert.ok(!out.includes("onclick"), "onclick removed");
    assert.ok(out.includes("x.png"), "img src kept");
    assert.ok(out.includes("/ok"), "safe href kept");
});

test("strips javascript: href and src", () => {
    const out = sanitizeExportedHtml('<a href="javascript:alert(1)">x</a><img src="javascript:alert(1)">');
    assert.ok(!out.includes("javascript:"), "javascript: removed");
});

test("preserves rich formatting (bold, tables, inline styles)", () => {
    const out = sanitizeExportedHtml(
        '<p style="color:#000"><b>bold</b> <i>italic</i></p><table><tr><td>cell</td></tr></table>',
    );
    assert.ok(out.includes("<b>bold</b>"), "bold kept");
    assert.ok(out.includes("<i>italic</i>"), "italic kept");
    assert.ok(out.includes("cell"), "table cell kept");
    assert.ok(out.includes("color"), "inline style kept");
});

test("tolerates empty and non-string input", () => {
    assert.equal(sanitizeExportedHtml(""), "");
    assert.equal(sanitizeExportedHtml(null), "");
    assert.equal(typeof sanitizeExportedHtml(undefined), "string");
});
