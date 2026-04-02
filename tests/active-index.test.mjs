import test from "node:test";
import assert from "node:assert/strict";

import { findActiveIndexByScrollTop } from "../src/modules/active-index.mjs";

test("returns -1 when no article offsets are provided", () => {
  assert.equal(findActiveIndexByScrollTop([], 120), -1);
  assert.equal(findActiveIndexByScrollTop(null, 120), -1);
});

test("returns the last article whose top is at or above scroll position", () => {
  const tops = [0, 350, 700, 1050];

  assert.equal(findActiveIndexByScrollTop(tops, 0), 0);
  assert.equal(findActiveIndexByScrollTop(tops, 349), 1);
  assert.equal(findActiveIndexByScrollTop(tops, 350), 1);
  assert.equal(findActiveIndexByScrollTop(tops, 699), 2);
  assert.equal(findActiveIndexByScrollTop(tops, 1600), 3);
});

test("handles invalid scroll inputs safely", () => {
  const tops = [0, 100, 200];

  assert.equal(findActiveIndexByScrollTop(tops, Number.NaN), 0);
  assert.equal(findActiveIndexByScrollTop(tops, Number.POSITIVE_INFINITY), 0);
});
