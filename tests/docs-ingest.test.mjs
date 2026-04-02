import test from "node:test";
import assert from "node:assert/strict";

import {
  sanitizeIncomingPaths,
  getDocPath,
  filterUniqueDocs,
} from "../src/modules/docs-ingest.mjs";

test("sanitizeIncomingPaths trims and deduplicates", () => {
  assert.deepEqual(
    sanitizeIncomingPaths([" /tmp/a.md ", "", "/tmp/a.md", "/tmp/b.md", 42]),
    ["/tmp/a.md", "/tmp/b.md"],
  );
});

test("getDocPath returns empty string for invalid inputs", () => {
  assert.equal(getDocPath({ path: "/tmp/a.md" }), "/tmp/a.md");
  assert.equal(getDocPath({ path: 123 }), "");
  assert.equal(getDocPath(null), "");
});

test("filterUniqueDocs removes docs already loaded by canonical path", () => {
  const docs = [
    { path: "/tmp/a.md", name: "a.md" },
    { path: "/tmp/a.md", name: "a copy.md" },
    { path: "/tmp/b.md", name: "b.md" },
    { name: "without-path.md" },
  ];

  assert.deepEqual(
    filterUniqueDocs(docs, ["/tmp/a.md"]).map((doc) => doc.name),
    ["b.md", "without-path.md"],
  );
});
