import assert from "node:assert/strict";
import { test } from "node:test";
import { loader } from "../app/routes/health.ts";

test("health endpoint returns a successful no-cache response", async () => {
  const response = loader();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { service: "nora", status: "ok" });
});

test("health exposes deployment provenance only when Railway provides it", () => {
  const priorSha = process.env.RAILWAY_GIT_COMMIT_SHA;
  const priorBranch = process.env.RAILWAY_GIT_BRANCH;
  try {
    delete process.env.RAILWAY_GIT_COMMIT_SHA;
    delete process.env.RAILWAY_GIT_BRANCH;
    const local = loader();
    assert.equal(local.headers.get("X-Nora-Git-Sha"), null);
    assert.equal(local.headers.get("X-Nora-Git-Branch"), null);

    process.env.RAILWAY_GIT_COMMIT_SHA = "a".repeat(40);
    process.env.RAILWAY_GIT_BRANCH = "main";
    const deployed = loader();
    assert.equal(deployed.headers.get("X-Nora-Git-Sha"), "a".repeat(40));
    assert.equal(deployed.headers.get("X-Nora-Git-Branch"), "main");
    assert.equal(deployed.headers.get("Cache-Control"), "no-store");
  } finally {
    if (priorSha === undefined) delete process.env.RAILWAY_GIT_COMMIT_SHA;
    else process.env.RAILWAY_GIT_COMMIT_SHA = priorSha;
    if (priorBranch === undefined) delete process.env.RAILWAY_GIT_BRANCH;
    else process.env.RAILWAY_GIT_BRANCH = priorBranch;
  }
});
