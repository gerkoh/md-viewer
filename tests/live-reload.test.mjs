import test from "node:test";
import assert from "node:assert/strict";
import { createLiveReloadController } from "../src/modules/live-reload.mjs";

function wait(ms = 0) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, timeoutMs = 200) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await wait(5);
  }
}

test("setup syncs watched paths and binds listener once", async () => {
  const watchedCalls = [];
  const handlers = [];
  let listenCount = 0;

  const controller = createLiveReloadController({
    eventName: "doc-paths-changed",
    listen: async (_eventName, handler) => {
      listenCount++;
      handlers.push(handler);
      return () => {};
    },
    normalizePaths: (paths) => paths,
    getLoadedDocPaths: () => ["/tmp/a.md", "/tmp/b.md"],
    watchLoadedPaths: async (paths) => {
      watchedCalls.push(paths);
    },
    onChangedPaths: async () => {},
  });

  await controller.setup();
  await controller.setup();

  assert.equal(listenCount, 1);
  assert.equal(handlers.length, 1);
  assert.deepEqual(watchedCalls, [
    ["/tmp/a.md", "/tmp/b.md"],
    ["/tmp/a.md", "/tmp/b.md"],
  ]);
});

test("reload queue continues processing after callback failure", async () => {
  const handlers = [];
  const changedCalls = [];
  let shouldFail = true;

  const controller = createLiveReloadController({
    eventName: "doc-paths-changed",
    listen: async (_eventName, handler) => {
      handlers.push(handler);
      return () => {};
    },
    normalizePaths: (paths) => paths,
    getLoadedDocPaths: () => [],
    watchLoadedPaths: async () => {},
    onChangedPaths: async (paths) => {
      changedCalls.push(paths);
      if (shouldFail) {
        shouldFail = false;
        throw new Error("parse failure");
      }
    },
    onError: () => {},
  });

  await controller.setup();
  handlers[0]({ payload: { paths: ["/tmp/a.md"] } });
  await waitFor(() => changedCalls.length === 1);

  handlers[0]({ payload: { paths: ["/tmp/b.md"] } });
  await waitFor(() => changedCalls.length === 2);

  assert.deepEqual(changedCalls[0], ["/tmp/a.md"]);
  assert.deepEqual(changedCalls[1], ["/tmp/b.md"]);
});
