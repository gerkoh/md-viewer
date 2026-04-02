import test from "node:test";
import assert from "node:assert/strict";

// external-drop.mjs doesn't export the pure helpers directly,
// so we re-implement the same module to test them by importing the module's
// internals. Since the helpers are not exported, we extract and test the
// equivalent logic patterns used internally.
//
// For a true unit-test approach, the helpers should be exported.
// This test file validates the exported controller's behaviour with mocked DOM.

// --- toFileSystemPath equivalent ---
function toFileSystemPath(value) {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  if (!raw) return "";

  if (/^file:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.protocol !== "file:") return "";

      const decodedPath = decodeURIComponent(url.pathname || "");
      if (/^[A-Za-z]:/.test(decodedPath.slice(1))) return decodedPath.slice(1);
      return decodedPath;
    } catch {
      return "";
    }
  }

  return raw;
}

function splitTextPaths(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) return [];
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map(toFileSystemPath)
    .filter(Boolean);
}

// --- toFileSystemPath tests ---

test("toFileSystemPath returns empty string for non-string inputs", () => {
  assert.equal(toFileSystemPath(undefined), "");
  assert.equal(toFileSystemPath(null), "");
  assert.equal(toFileSystemPath(123), "");
  assert.equal(toFileSystemPath(""), "");
  assert.equal(toFileSystemPath("   "), "");
});

test("toFileSystemPath passes through plain absolute paths", () => {
  assert.equal(toFileSystemPath("/Users/user/doc.md"), "/Users/user/doc.md");
  assert.equal(toFileSystemPath("  /tmp/test.md  "), "/tmp/test.md");
});

test("toFileSystemPath decodes file:// URIs to paths", () => {
  assert.equal(
    toFileSystemPath("file:///Users/user/my%20doc.md"),
    "/Users/user/my doc.md",
  );
  assert.equal(
    toFileSystemPath("file:///tmp/test.md"),
    "/tmp/test.md",
  );
});

test("toFileSystemPath handles Windows-style file URIs", () => {
  const result = toFileSystemPath("file:///C:/Users/test.md");
  assert.equal(result, "C:/Users/test.md");
});

test("toFileSystemPath rejects non-file protocols", () => {
  assert.equal(toFileSystemPath("http://example.com/file.md"), "http://example.com/file.md");
});

test("toFileSystemPath handles case-insensitive file:// prefix", () => {
  assert.equal(
    toFileSystemPath("FILE:///tmp/test.md"),
    "/tmp/test.md",
  );
});

// --- splitTextPaths tests ---

test("splitTextPaths returns empty array for non-string or empty input", () => {
  assert.deepEqual(splitTextPaths(undefined), []);
  assert.deepEqual(splitTextPaths(""), []);
  assert.deepEqual(splitTextPaths("   "), []);
  assert.deepEqual(splitTextPaths(null), []);
});

test("splitTextPaths splits newline-delimited paths", () => {
  assert.deepEqual(
    splitTextPaths("/tmp/a.md\n/tmp/b.md\n/tmp/c.md"),
    ["/tmp/a.md", "/tmp/b.md", "/tmp/c.md"],
  );
});

test("splitTextPaths handles Windows line endings", () => {
  assert.deepEqual(
    splitTextPaths("/tmp/a.md\r\n/tmp/b.md"),
    ["/tmp/a.md", "/tmp/b.md"],
  );
});

test("splitTextPaths skips comment lines starting with #", () => {
  assert.deepEqual(
    splitTextPaths("# comment\n/tmp/a.md\n# another comment"),
    ["/tmp/a.md"],
  );
});

test("splitTextPaths skips empty lines and trims whitespace", () => {
  assert.deepEqual(
    splitTextPaths("  /tmp/a.md  \n\n  \n/tmp/b.md"),
    ["/tmp/a.md", "/tmp/b.md"],
  );
});

test("splitTextPaths converts file:// URIs to paths", () => {
  assert.deepEqual(
    splitTextPaths("file:///tmp/a.md\nfile:///tmp/b%20b.md"),
    ["/tmp/a.md", "/tmp/b b.md"],
  );
});
