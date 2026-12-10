import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, test } from "node:test";
import { createCookieSessionStorage } from "react-router";

const baseUrl = "http://127.0.0.1:41237";
const secret = "nora-test-session-secret-not-for-deployment";
const token = "nora-test-moodle-token-not-for-deployment";
const identity = "nora-test-unverified-student";
const qaLogin = "qa-fixture-user";
const qaPassword = "qa-fixture-password-not-for-deploy";
const authorization = "Basic " + Buffer.from(qaLogin + ":" + qaPassword).toString("base64");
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
      MOODLE_TOKEN: process.env.NORA_MOODLE_LIVE === "1" ? process.env.MOODLE_TOKEN : token,
      MOODLE_TEST_LOGIN: qaLogin,
      MOODLE_TEST_PASSWORD: qaPassword,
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
  for (const value of [secret, token, identity, qaPassword, authorization]) {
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
  for (const value of [secret, token, identity, qaPassword, authorization]) {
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

test("public QA refuses anonymous and wrong credentials even with a configured token", async () => {
  for (const headers of [{}, { Authorization: "Basic d3Jvbmc6d3Jvbmc=" }]) {
    const response = await fetch(baseUrl + "/test/login", { headers, redirect: "manual" });
    assert.equal(response.status, 401);
    assert.ok(response.headers.get("WWW-Authenticate")?.startsWith("Basic"));
    assert.equal(response.headers.get("Set-Cookie"), null);
    assert.ok(response.headers.get("Cache-Control")?.includes("no-store"));
    assert.ok(!(await response.text()).includes(qaPassword));
  }
  await check("/test/courses", {}, 401);
});

test(
  "real test Moodle token authorizes courses only within the isolated test session",
  { skip: process.env.NORA_MOODLE_LIVE !== "1" },
  async () => {
    const liveToken = process.env.MOODLE_TOKEN;
    assert.ok(liveToken, "Missing Moodle CI secret");
    const path = "/test/courses";
    const checkPrivate = async (response, expectedStatus) => {
      assert.equal(response.status, expectedStatus);
      assert.ok(response.headers.get("Cache-Control")?.includes("no-store"));
      assert.ok(!JSON.stringify([...response.headers]).includes(liveToken));
      const body = await response.text();
      for (const value of [liveToken, qaPassword, authorization]) {
        assert.ok(!body.includes(value), "Private credential leaked");
      }
      return body;
    };
    const signedIn = await fetch(baseUrl + "/test/login", {
      headers: { Authorization: authorization },
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    });
    await checkPrivate(signedIn, 303);
    assert.equal(signedIn.headers.get("Location"), path);
    const setCookie = signedIn.headers.get("Set-Cookie");
    assert.ok(setCookie?.startsWith("__nora_test_session="));
    assert.ok(setCookie.includes("HttpOnly"));
    assert.ok(setCookie.includes("Secure"));
    const cookie = setCookie.split(";")[0];
    const page = await checkPrivate(
      await fetch(baseUrl + path, {
        headers: { Cookie: cookie },
        signal: AbortSignal.timeout(20000),
      }),
      200,
    );
    assert.ok(page.includes("Мої курси"));
    const count = page.match(/Курсів:\s*(?:<!--.*?-->)?([1-9][0-9]*)/);
    assert.ok(count, "Real test account returned no courses");
    console.info("Live HTTP test: own courses returned:", Number(count[1]));
    await checkPrivate(
      await fetch(baseUrl + "/api/session-check", { method: "POST", headers: { Cookie: cookie } }),
      401,
    );
    await checkPrivate(
      await fetch(baseUrl + path, {
        method: "POST",
        headers: { Origin: baseUrl, Cookie: cookie },
        body: new URLSearchParams({ intent: "logout" }),
        redirect: "manual",
      }),
      303,
    );
    await checkPrivate(await fetch(baseUrl + path, { headers: { Cookie: cookie } }), 401);
    assert.ok(!output.includes(liveToken), "Moodle credential leaked into server log");
  },
);
