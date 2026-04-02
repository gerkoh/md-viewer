import test from "node:test";
import assert from "node:assert/strict";

import { classifyLinkHref } from "../src/modules/link-policy.mjs";

test("anchor links are classified as anchor", () => {
  assert.equal(classifyLinkHref("#section-2"), "anchor");
  assert.equal(classifyLinkHref("#top"), "anchor");
});

test("all non-anchor links are classified as external", () => {
  assert.equal(classifyLinkHref("https://example.com"), "external");
  assert.equal(classifyLinkHref("mailto:person@example.com"), "external");
  assert.equal(classifyLinkHref("tel:+1234567"), "external");
  assert.equal(classifyLinkHref("data:text/html,hello"), "external");
  assert.equal(classifyLinkHref("file:///tmp/readme.md"), "external");
  assert.equal(classifyLinkHref("/docs/readme.md"), "external");
  assert.equal(classifyLinkHref("./docs/readme.md"), "external");
  assert.equal(classifyLinkHref("../docs/readme.md"), "external");
  assert.equal(classifyLinkHref("docs/readme.md"), "external");
});

test("empty or whitespace-only href is classified as external", () => {
  assert.equal(classifyLinkHref(""), "external");
  assert.equal(classifyLinkHref("   "), "external");
});
