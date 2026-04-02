import test from "node:test";
import assert from "node:assert/strict";

import { toDocLabel } from "../src/modules/doc-label.mjs";

test("strips .md extension", () => {
  assert.equal(toDocLabel("readme.md"), "readme");
});

test("strips .markdown extension", () => {
  assert.equal(toDocLabel("notes.markdown"), "notes");
});

test("strips .mdown extension", () => {
  assert.equal(toDocLabel("guide.mdown"), "guide");
});

test("strips .mkd extension", () => {
  assert.equal(toDocLabel("doc.mkd"), "doc");
});

test("case-insensitive extension match", () => {
  assert.equal(toDocLabel("README.MD"), "README");
});

test("leaves non-markdown extensions untouched", () => {
  assert.equal(toDocLabel("file.txt"), "file.txt");
});

test("handles names with dots before the extension", () => {
  assert.equal(toDocLabel("my.notes.md"), "my.notes");
});

test("returns empty string for non-string input", () => {
  assert.equal(toDocLabel(null), "");
  assert.equal(toDocLabel(undefined), "");
  assert.equal(toDocLabel(42), "");
});
