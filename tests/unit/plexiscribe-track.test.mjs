import { test } from "node:test";
import assert from "node:assert/strict";
import { diffText, renderTrackedHtml, acceptAll, rejectAll, toChangeRecords, escapeHtml } from "../../src/js/plexiscribe/track.js";
import { parseCsv, parseJson, extractFields, applyRecord, mergeAll, missingFields } from "../../src/js/plexiscribe/merge.js";
import { extractHeadings, buildTocHtml } from "../../src/js/plexiscribe/toc.js";

// ---- track.js ----

test("diffText identical strings are a single retain", () => {
  const ops = diffText("hello", "hello");
  assert.deepEqual(ops, [{ type: "retain", text: "hello" }]);
});

test("diffText detects pure insertion", () => {
  const ops = diffText("abc", "abXc");
  assert.deepEqual(ops, [
    { type: "retain", text: "ab" },
    { type: "insert", text: "X" },
    { type: "retain", text: "c" },
  ]);
});

test("diffText detects pure deletion", () => {
  const ops = diffText("abcd", "abd");
  assert.equal(ops.some((o) => o.type === "delete" && o.text === "c"), true);
});

test("diffText handles full replacement", () => {
  const ops = diffText("old", "new");
  assert.equal(ops.some((o) => o.type === "delete" && o.text === "old"), true);
  assert.equal(ops.some((o) => o.type === "insert" && o.text === "new"), true);
});

test("renderTrackedHtml marks insertions and deletions", () => {
  const html = renderTrackedHtml("abc", diffText("abc", "abXc"), "Alice");
  assert.ok(html.includes("<ins data-tc-author=\"Alice\">X</ins>"));
  const del = renderTrackedHtml("abcd", diffText("abcd", "abd"), "Bob");
  assert.ok(del.includes("<del"));
});

test("acceptAll keeps text and drops markers", () => {
  const html = renderTrackedHtml("abc", diffText("abc", "abXc"), "Alice");
  const accepted = acceptAll(html);
  assert.ok(!accepted.includes("<ins"));
  assert.ok(accepted.includes("abXc"));
});

test("renderTrackedHtml preserves text after a deletion (regression)", () => {
  const html = renderTrackedHtml("abcd", diffText("abcd", "abXd"), "Alice");
  assert.ok(html.includes("<del"));
  assert.ok(html.includes("<ins"));
  assert.ok(acceptAll(html).includes("abXd"));
  assert.ok(rejectAll(html).includes("abcd"));
});

test("acceptAll drops deleted text", () => {
  const html = renderTrackedHtml("abcd", diffText("abcd", "abd"), "Alice");
  const accepted = acceptAll(html);
  assert.ok(!accepted.includes("c"));
  assert.ok(accepted.includes("abd"));
});

test("rejectAll removes insertions and restores deletions", () => {
  const changes = toChangeRecords(diffText("abcd", "abXd"), "Alice", 1);
  const tracked = renderTrackedHtml("abcd", diffText("abcd", "abXd"), "Alice");
  const rejected = rejectAll(tracked, changes);
  assert.ok(!rejected.includes("<ins"));
  assert.ok(!rejected.includes("<del"));
  assert.ok(rejected.includes("abcd"));
});

test("escapeHtml escapes markup", () => {
  assert.equal(escapeHtml("<b>&"), "&lt;b&gt;&amp;");
});

// ---- merge.js ----

test("parseCsv handles quoted fields and commas", () => {
  const rows = parseCsv('Name,City\n"Alice, A.","Paris, FR"\nBob,"New York"');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].Name, "Alice, A.");
  assert.equal(rows[0].City, "Paris, FR");
  assert.equal(rows[1].City, "New York");
});

test("parseJson handles arrays and object wrappers", () => {
  assert.deepEqual(parseJson('[{"a":1}]'), [{ a: 1 }]);
  assert.deepEqual(parseJson('{"rows":[{"a":1}]}'), [{ a: 1 }]);
  assert.deepEqual(parseJson('{"data":[{"a":2}]}'), [{ a: 2 }]);
  assert.deepEqual(parseJson('{"a":3}'), [{ a: 3 }]);
  assert.equal(parseJson("{bad"), null);
});

test("extractFields finds unique merge fields", () => {
  assert.deepEqual(extractFields("Hi {{Name}}, from {{ City }} and {{Name}}"), ["Name", "City"]);
});

test("applyRecord substitutes fields and skips unknown", () => {
  assert.equal(applyRecord("Hi {{Name}}!", { Name: "Alice" }), "Hi Alice!");
  assert.equal(applyRecord("Hi {{Missing}}!", { Name: "Alice" }), "Hi !");
});

test("mergeAll bounds rows", () => {
  const rows = [{ n: 1 }, { n: 2 }, { n: 3 }];
  assert.equal(mergeAll("x{{n}}", rows, 2).length, 2);
});

test("missingFields reports fields absent from the header", () => {
  const rows = [{ Name: "A", City: "B" }];
  assert.deepEqual(missingFields("{{Name}} {{City}} {{Zip}}", rows), ["Zip"]);
});

// ---- toc.js ----

test("extractHeadings finds h1-h6 with text", () => {
  const headings = extractHeadings("<h1>Intro</h1><p>x</p><h2>Details &amp; More</h2><h3>Sub</h3>");
  assert.equal(headings.length, 3);
  assert.equal(headings[0].level, 1);
  assert.equal(headings[0].text, "Intro");
  assert.equal(headings[1].text, "Details & More");
  assert.equal(headings[2].level, 3);
});

test("extractHeadings deduplicates ids", () => {
  const headings = extractHeadings("<h1>Intro</h1><h1>Intro</h1>");
  assert.equal(headings[0].id, "intro");
  assert.equal(headings[1].id, "intro-2");
});

test("buildTocHtml indents by level and escapes text", () => {
  const html = buildTocHtml([{ level: 1, text: "Intro", id: "intro" }, { level: 2, text: "<Script>", id: "script" }], "Contents");
  assert.ok(html.includes("Contents"));
  assert.ok(html.includes("padding-left:0px"));
  assert.ok(html.includes("padding-left:16px"));
  assert.ok(html.includes("&lt;Script&gt;"));
  assert.ok(html.includes('href="#intro"'));
});
