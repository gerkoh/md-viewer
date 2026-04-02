import test from "node:test";
import assert from "node:assert/strict";
import { applyReorderState } from "../src/modules/reorder-state.mjs";

function names(items) {
  return items.map((item) => item.name);
}

test("no-op for invalid indexes", () => {
  const docs = [{ name: "a" }, { name: "b" }];
  const result = applyReorderState(docs, 0, -1, 1);
  assert.equal(result.moved, false);
  assert.equal(result.docs, docs);
  assert.equal(result.activeIndex, 0);
});

test("moves an item upward and updates active index", () => {
  const docs = [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }];
  const result = applyReorderState(docs, 2, 3, 1);

  assert.equal(result.moved, true);
  assert.deepEqual(names(result.docs), ["a", "d", "b", "c"]);
  assert.equal(result.activeIndex, 3);
  assert.deepEqual(names(docs), ["a", "b", "c", "d"]);
});

test("moves an item downward and updates active index", () => {
  const docs = [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }];
  const result = applyReorderState(docs, 1, 0, 3);

  assert.equal(result.moved, true);
  assert.deepEqual(names(result.docs), ["b", "c", "a", "d"]);
  assert.equal(result.activeIndex, 0);
});

test("active item follows when it is the dragged item", () => {
  const docs = [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }];
  const result = applyReorderState(docs, 0, 0, 4);

  assert.equal(result.moved, true);
  assert.deepEqual(names(result.docs), ["b", "c", "d", "a"]);
  assert.equal(result.activeIndex, 3);
});

test("insertAt that produces same order is a no-op", () => {
  const docs = [{ name: "a" }, { name: "b" }, { name: "c" }];
  assert.equal(applyReorderState(docs, 1, 1, 1).moved, false);
  assert.equal(applyReorderState(docs, 1, 1, 2).moved, false);
});
