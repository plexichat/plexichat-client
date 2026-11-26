import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alignObjects,
  distributeObjects,
  translateObjects,
  unionBounds,
  reorderItems,
  mergeBounds,
} from "../../src/js/whiteboard/arrange.js";

test("unionBounds returns null for empty input", () => {
  assert.equal(unionBounds([]), null);
  assert.equal(unionBounds(null), null);
});

test("unionBounds spans all objects", () => {
  const u = unionBounds([
    { x: 10, y: 20, w: 30, h: 40 },
    { x: 100, y: 200, w: 5, h: 5 },
  ]);
  assert.deepEqual(u, { x: 10, y: 20, w: 95, h: 185 });
});

test("alignObjects left aligns to the union left edge", () => {
  const objs = [
    { x: 10, y: 10, w: 100, h: 20 },
    { x: 300, y: 50, w: 40, h: 20 },
    { x: 150, y: 100, w: 60, h: 20 },
  ];
  alignObjects(objs, "left");
  assert.equal(objs[0].x, 10);
  assert.equal(objs[1].x, 10);
  assert.equal(objs[2].x, 10);
});

test("alignObjects center/right/top/middle/bottom", () => {
  const objs = [
    { x: 0, y: 0, w: 100, h: 10 },
    { x: 0, y: 0, w: 40, h: 30 },
  ];
  alignObjects(objs, "center");
  assert.equal(objs[0].x, 0); // (100-100)/2
  assert.equal(objs[1].x, 30); // (100-40)/2
  alignObjects(objs, "right");
  assert.equal(objs[0].x, 0);
  assert.equal(objs[1].x, 60); // 100-40
  alignObjects(objs, "middle");
  assert.equal(objs[0].y, 10); // (30-10)/2 with union h=30 -> 10
  assert.equal(objs[1].y, 0);
  alignObjects(objs, "bottom");
  assert.equal(objs[0].y, 20); // union bottom 30 - height 10
  assert.equal(objs[1].y, 0); // union bottom 30 - height 30
  alignObjects(objs, "top");
  assert.equal(objs[0].y, 0);
  assert.equal(objs[1].y, 0);
});

test("alignObjects requires at least two objects and a valid mode", () => {
  const one = [{ x: 5, y: 5, w: 10, h: 10 }];
  const before = JSON.stringify(one);
  alignObjects(one, "left");
  assert.equal(JSON.stringify(one), before);
  const two = [
    { x: 0, y: 0, w: 10, h: 10 },
    { x: 50, y: 0, w: 10, h: 10 },
  ];
  const twoBefore = JSON.stringify(two);
  alignObjects(two, "diagonal");
  assert.equal(JSON.stringify(two), twoBefore);
});

test("distributeObjects spaces items evenly along the axis", () => {
  const objs = [
    { x: 0, y: 0, w: 10, h: 10 },
    { x: 100, y: 0, w: 10, h: 10 },
    { x: 50, y: 0, w: 10, h: 10 },
  ];
  distributeObjects(objs, "horizontal");
  // union: x 0..110 (110 wide), sizes 10+10+10, free 80, gap 40.
  const xs = objs.map((o) => o.x).sort((a, b) => a - b);
  assert.deepEqual(xs, [0, 50, 100]);
});

test("distributeObjects vertical distributes on y", () => {
  const objs = [
    { x: 0, y: 0, w: 10, h: 10 },
    { x: 0, y: 100, w: 10, h: 10 },
    { x: 0, y: 50, w: 10, h: 10 },
  ];
  distributeObjects(objs, "vertical");
  const ys = objs.map((o) => o.y).sort((a, b) => a - b);
  assert.deepEqual(ys, [0, 50, 100]);
});

test("distributeObjects requires at least three objects", () => {
  const two = [
    { x: 0, y: 0, w: 10, h: 10 },
    { x: 100, y: 0, w: 10, h: 10 },
  ];
  const before = JSON.stringify(two);
  distributeObjects(two, "horizontal");
  assert.equal(JSON.stringify(two), before);
});

test("translateObjects shifts every object", () => {
  const objs = [
    { x: 0, y: 0, w: 10, h: 10 },
    { x: 5, y: 7, w: 10, h: 10 },
  ];
  translateObjects(objs, 3, -2);
  assert.equal(objs[0].x, 3);
  assert.equal(objs[0].y, -2);
  assert.equal(objs[1].x, 8);
  assert.equal(objs[1].y, 5);
});

test("reorderItems moves ids to front or back", () => {
  const arr = [
    { id: "a" },
    { id: "b" },
    { id: "c" },
  ];
  assert.deepEqual(reorderItems(arr, ["a"], "front").map((x) => x.id), ["b", "c", "a"]);
  assert.deepEqual(reorderItems(arr, ["c"], "back").map((x) => x.id), ["c", "a", "b"]);
  assert.deepEqual(reorderItems(arr, ["a", "b"], "front").map((x) => x.id), ["c", "a", "b"]);
  assert.deepEqual(reorderItems(arr, [], "front").map((x) => x.id), ["a", "b", "c"]);
});

test("mergeBounds combines two boxes", () => {
  assert.deepEqual(
    mergeBounds({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 30, w: 5, h: 5 }),
    { x: 0, y: 0, w: 25, h: 35 }
  );
  assert.deepEqual(mergeBounds(null, { x: 1, y: 2, w: 3, h: 4 }), { x: 1, y: 2, w: 3, h: 4 });
  assert.equal(mergeBounds(null, null), null);
});
