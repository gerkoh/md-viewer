import test from "node:test";
import assert from "node:assert/strict";

import { isPrimaryModifierPressed } from "../src/modules/keyboard.mjs";

function fakeEvent({ metaKey = false, ctrlKey = false } = {}) {
  return { metaKey, ctrlKey };
}

test("returns true when metaKey is pressed", () => {
  assert.equal(isPrimaryModifierPressed(fakeEvent({ metaKey: true })), true);
});

test("returns true when ctrlKey is pressed", () => {
  assert.equal(isPrimaryModifierPressed(fakeEvent({ ctrlKey: true })), true);
});

test("returns true when both metaKey and ctrlKey are pressed", () => {
  assert.equal(isPrimaryModifierPressed(fakeEvent({ metaKey: true, ctrlKey: true })), true);
});

test("returns false when neither modifier is pressed", () => {
  assert.equal(isPrimaryModifierPressed(fakeEvent()), false);
});
