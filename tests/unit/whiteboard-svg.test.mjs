import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBoardSvg, escapeXml, safeColor, safeFill } from "../../src/js/whiteboard/svg.js";

const BASE = { width: 800, height: 600 };

test("svg escapes text and attributes", () => {
  assert.equal(escapeXml(`<a & "b">`), "&lt;a &amp; &quot;b&quot;&gt;");
  assert.equal(safeColor("red", "#fff"), "#fff");
  assert.equal(safeColor("#36c5ff", "#fff"), "#36c5ff");
  assert.equal(safeFill("transparent", "#fff"), "none");
  assert.equal(safeFill("#123456", "#fff"), "#123456");
});

test("svg renders the expanded shape library", () => {
  const types = ["triangle", "diamond", "hexagon", "star", "cloud", "database", "document", "chevron", "rect", "ellipse", "line", "arrow"];
  const shapes = types.map((type, i) => ({
    id: "s" + i,
    type,
    x: 10 + i * 10,
    y: 10,
    w: 60,
    h: 40,
    color: "#36c5ff",
    fill: "none",
    width: 2,
  }));
  const svg = buildBoardSvg({ ...BASE, shapes });
  assert.ok(svg.length > 0);
  const empty = buildBoardSvg(BASE);
  for (const type of types) {
    // Each declared shape type must contribute rendered content beyond
    // the empty-board wrapper.
    const single = buildBoardSvg({ ...BASE, shapes: [{ id: 's', type, x: 10, y: 10, w: 60, h: 40, color: '#36c5ff', fill: 'none', width: 2 }] });
    assert.ok(single.length > empty.length, `shape type ${type} must render content`);
  }
  assert.ok(svg.includes("<polygon"));
  assert.ok(svg.includes("<ellipse"));
  assert.ok(svg.includes("<path"));
  assert.ok(svg.includes("<circle"));
  assert.ok(svg.includes("<line"));
});

test("svg embeds images with escaped href", () => {
  const svg = buildBoardSvg({
    ...BASE,
    images: [{ id: "im1", x: 5, y: 6, w: 100, h: 80, src: "data:image/png;base64,AAAA&<evil>" }],
  });
  assert.ok(svg.includes("<image"));
  assert.ok(svg.includes("&amp;&lt;evil&gt;"));
});

test("svg renders notes with author title", () => {
  const svg = buildBoardSvg({
    ...BASE,
    notes: [{ id: "n1", x: 50, y: 60, color: "#ffd166", author: "Alice & Bob" }],
  });
  assert.ok(svg.includes("<title>Alice &amp; Bob</title>"));
});

test("svg sanitizes non-finite coordinates", () => {
  const svg = buildBoardSvg({
    ...BASE,
    shapes: [{ id: "s", type: "rect", x: "oops", y: NaN, w: "bad", h: 40, color: "#fff", width: 2 }],
    strokes: [{ points: [{ x: "x", y: 1 }, { x: 2, y: 3 }], color: "#fff", width: 2 }],
  });
  assert.ok(svg.includes('x="0"'));
  assert.ok(svg.includes('y="0"'));
});
