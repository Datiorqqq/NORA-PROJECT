import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, test } from "node:test";
import { createCookieSessionStorage } from "react-router";

const baseUrl = "http://127.0.0.1:41237";
const secret = "nora-test-session-secret-not-for-deployment";
const token = "nora-test-moodle-token-not-for-deployment";
const identity = "nora-test-unverified-student";
let server;
let output = "";

function collect(chunk) {
  output += chunk.toString();
}

before(async () => {
  server = spawn("node_modules/.bin/react-router-serve", ["./build/server/index.js"], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: "41237",
      SESSION_SECRET: secret,
      MOODLE_TOKEN: token,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", collect);
  server.stderr.on("data", collect);

  for (let attempt = 0; attempt < 40; attempt++) {
    if (server.exitCode !== null) throw new Error("Built application exited");
    try {
      const response = await fetch(baseUrl + "/health", { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).service === "nora") return;
    } catch {
      // The server may not yet be listening.
    }
    await delay(250);
  }
  throw new Error("Built application did not become ready");
});

after(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    await new Promise((resolve) => {
      server.once("exit", resolve);
      server.kill();
    });
  }
  for (const value of [secret, token, identity]) {
    assert.ok(!output.includes(value), "Private test value leaked into server logs");
  }
});

async function check(path, options, status, expectedBody) {
  const response = await fetch(baseUrl + path, {
    ...options,
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, status);
  const body = await response.text();
  for (const value of [secret, token, identity]) {
    assert.ok(!body.includes(value), "Private test value leaked into HTTP response");
    assert.ok(
      !JSON.stringify([...response.headers]).includes(value),
      "Private test value leaked into HTTP headers",
    );
  }
  if (expectedBody) assert.deepEqual(JSON.parse(body), expectedBody);
  return response.headers;
}

test("unverified signed cookie and supplied identity cannot authenticate through HTTP", async () => {
  const storage = createCookieSessionStorage({
    cookie: { name: "__nora_session", secrets: [secret] },
  });
  const session = await storage.getSession();
  session.set("studentId", identity);
  const cookie = (await storage.commitSession(session)).split(";")[0];

  for (const headers of [{}, { Cookie: "__nora_session=invalid" }, { Cookie: cookie }]) {
    const responseHeaders = await check(
      "/api/session-check",
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: identity, token }),
      },
      401,
      { error: "Unauthorized" },
    );
    assert.equal(responseHeaders.get("Cache-Control"), "private, no-store");
    assert.equal(responseHeaders.get("Set-Cookie"), null);
  }
});

test("unsupported HTTP methods have no-cache protection", async () => {
  for (const method of ["GET", "PUT", "PATCH", "DELETE"]) {
    const headers = await check("/api/session-check", { method }, 405, {
      error: "Method not allowed",
    });
    assert.equal(headers.get("Allow"), "POST");
    assert.equal(headers.get("Cache-Control"), "private, no-store");
  }
});

test("public HTML does not disclose test credentials", async () => {
  await check("/", {}, 200);
});
