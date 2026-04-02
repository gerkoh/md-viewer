import test from "node:test";
import assert from "node:assert/strict";
import {
  getDropTargetFromRows,
  getInsertIndexFromDropTarget,
} from "../src/modules/reorder-logic.mjs";

function makeRows(count, rowHeight = 20) {
  return Array.from({ length: count }, (_, i) => ({
    el: { dataset: { index: String(i) } },
    top: i * rowHeight,
    bottom: (i + 1) * rowHeight,
  }));
}

function getTargetSummary(rows, clientY, srcIndex) {
  const target = getDropTargetFromRows(rows, clientY, srcIndex);
  if (!target) return null;
  return {
    index: Number.parseInt(target.el.dataset.index, 10),
    position: target.position,
    insertAt: getInsertIndexFromDropTarget(target),
  };
}

test("returns null when no other rows are available", () => {
  const rows = makeRows(1);
  const target = getDropTargetFromRows(rows, 10, 0);
  assert.equal(target, null);
});

test("above first and below last clamp correctly", () => {
  const rows = makeRows(4);
  assert.deepEqual(getTargetSummary(rows, -10, 2), {
    index: 0,
    position: "above",
    insertAt: 0,
  });
  assert.deepEqual(getTargetSummary(rows, 200, 2), {
    index: 3,
    position: "below",
    insertAt: 4,
  });
});

test("row midpoint split chooses above/below consistently", () => {
  const rows = makeRows(5);
  assert.deepEqual(getTargetSummary(rows, 29, 2), {
    index: 1,
    position: "above",
    insertAt: 1,
  });
  assert.deepEqual(getTargetSummary(rows, 30, 2), {
    index: 1,
    position: "below",
    insertAt: 2,
  });
});

test("source row gap keeps no-op slots around dragged row", () => {
  const rows = makeRows(5);
  assert.deepEqual(getTargetSummary(rows, 49, 2), {
    index: 1,
    position: "below",
    insertAt: 2,
  });
  assert.deepEqual(getTargetSummary(rows, 50, 2), {
    index: 3,
    position: "above",
    insertAt: 3,
  });
  assert.deepEqual(getTargetSummary(rows, 51, 2), {
    index: 3,
    position: "above",
    insertAt: 3,
  });
});

test("insert index parser rejects invalid targets", () => {
  assert.equal(getInsertIndexFromDropTarget(null), null);
  assert.equal(getInsertIndexFromDropTarget({ el: null, position: "above" }), null);
  assert.equal(
    getInsertIndexFromDropTarget({ el: { dataset: { index: "x" } }, position: "above" }),
    null,
  );
  assert.equal(
    getInsertIndexFromDropTarget({ el: { dataset: { index: "2x" } }, position: "above" }),
    null,
  );
});
