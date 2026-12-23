import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, test } from "node:test";
import { createCookieSessionStorage } from "react-router";

const baseUrl = "http://127.0.0.1:41237";
const secret = "nora-test-session-secret-not-for-deployment";
const token = "nora-test-moodle-token-not-for-deployment";
const identity = "nora-test-unverified-student";
const invite = "a".repeat(43);
const inviteHash = createHash("sha256").update(invite).digest("hex");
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
      NORA_QA_INVITE: inviteHash + ":" + (Date.now() + 60 * 60 * 1000),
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
  for (const value of [secret, token, identity, invite]) {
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
  for (const value of [secret, token, identity, invite]) {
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

test("public QA has no Basic challenge and rejects missing or invalid invitations", async () => {
  const old = await fetch(baseUrl + "/test/login", { redirect: "manual" });
  assert.equal(old.status, 303);
  assert.equal(old.headers.get("Location"), "/");
  const page = await fetch(baseUrl + "/");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("WWW-Authenticate"), null);
  assert.equal(page.headers.get("Referrer-Policy"), "same-origin");
  const body = await page.text();
  assert.ok(body.includes('class="btn moodle-test-login-button" disabled=""'));
  assert.ok(!body.includes(invite));
  for (const value of ["", "b".repeat(43)]) {
    const response = await fetch(baseUrl + "/?index", {
      method: "POST",
      headers: { Origin: baseUrl },
      body: new URLSearchParams({ invite: value }),
      redirect: "manual",
    });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("WWW-Authenticate"), null);
    assert.equal(response.headers.get("Set-Cookie"), null);
    assert.ok(response.headers.get("Cache-Control")?.includes("no-store"));
  }
  await check("/test/courses", {}, 401);
  await check("/test/di/query", {}, 405, { error: "method_not_allowed" });
  await check(
    "/test/di/query",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "upcoming" }),
    },
    401,
    { error: "unauthorized" },
  );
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
      for (const value of [liveToken, invite]) {
        assert.ok(!body.includes(value), "Private credential leaked");
      }
      return body;
    };
    const signedIn = await fetch(baseUrl + "/?index", {
      method: "POST",
      headers: { Origin: baseUrl },
      body: new URLSearchParams({ invite }),
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    });
    await checkPrivate(signedIn, 303);
    assert.equal(signedIn.headers.get("Location"), path);
    const cookies = signedIn.headers.getSetCookie();
    const setCookie = cookies.find((value) => value.startsWith("__nora_test_session="));
    const grantCookie = cookies.find((value) => value.startsWith("__nora_test_grant="));
    assert.ok(setCookie);
    assert.ok(grantCookie?.includes("HttpOnly"));
    assert.ok(setCookie.includes("HttpOnly"));
    assert.ok(setCookie.includes("Secure"));
    assert.equal(signedIn.headers.get("WWW-Authenticate"), null);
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
    const query = (payload) =>
      fetch(baseUrl + "/test/di/query", {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25000),
      });
    const facts = [];
    for (const kind of ["past_deadlines", "upcoming"]) {
      const result = JSON.parse(await checkPrivate(await query({ kind }), 200));
      assert.equal(result.operation, kind);
      assert.equal(result.source, "moodle");
      assert.ok(["ok", "insufficient_data"].includes(result.status));
      assert.ok(Array.isArray(result.items));
      assert.ok(result.appliedRules.length > 0);
      for (const item of result.items) {
        assert.equal(item.submissionState, "unknown");
        assert.ok(item.dueAtUtc);
        assert.ok(
          kind === "upcoming"
            ? Date.parse(item.dueAtUtc) >= Date.parse(result.asOfUtc)
            : Date.parse(item.dueAtUtc) < Date.parse(result.asOfUtc),
        );
      }
      if (result.warnings.some((warning) => warning.startsWith("moodle_omitted:"))) {
        assert.equal(result.status, "insufficient_data");
      }
      facts.push(result);
    }
    const dated = facts.reduce((sum, result) => sum + result.items.length, 0);
    assert.ok(dated > 0, "No real dated assignments reached DI");
    console.info("Live HTTP DI: dated assignments:", dated, "status:", facts[0].status);
    await checkPrivate(await query({ kind: "upcoming", studentId: identity }), 400);
    const overview = await checkPrivate(
      await fetch(baseUrl + "/test/overview", {
        headers: { Cookie: cookie },
        signal: AbortSignal.timeout(25000),
      }),
      200,
    );
    assert.ok(overview.includes("Найближчі дедлайни"));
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
    await checkPrivate(await query({ kind: "upcoming" }), 401);
    const grant = grantCookie.split(";")[0];
    const home = await checkPrivate(
      await fetch(baseUrl + "/", { headers: { Cookie: grant } }),
      200,
    );
    assert.ok(home.includes('class="btn moodle-test-login-button">'));
    const reentry = await fetch(baseUrl + "/?index", {
      method: "POST",
      headers: { Origin: baseUrl, Cookie: grant },
      body: new URLSearchParams({ intent: "login" }),
      redirect: "manual",
    });
    await checkPrivate(reentry, 303);
    assert.ok(!output.includes(liveToken), "Moodle credential leaked into server log");
  },
);

async function until(probe, message) {
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      // Navigation can temporarily destroy the browser execution context.
    }
    await delay(200);
  }
  throw new Error(message);
}

async function withChrome(callback) {
  const profile = await mkdtemp(join(tmpdir(), "nora-qa-"));
  const chrome = spawn(
    process.env.CHROME_BIN || "google-chrome",
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let failed = false;
  chrome.on("error", () => (failed = true));
  let socket;
  try {
    const target = await until(async () => {
      if (failed || chrome.exitCode !== null) return false;
      const port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
      const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      return pages.find((page) => page.type === "page")?.webSocketDebuggerUrl;
    }, "Chrome CDP did not become available");
    socket = new WebSocket(target);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("Chrome CDP connection failed")), {
        once: true,
      });
    });
    let sequence = 0;
    const pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timeout);
      if (message.error) entry.reject(new Error("Chrome CDP command failed"));
      else entry.resolve(message.result);
    });
    function command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timeout = setTimeout(() => {
          pending.delete(id);
          reject(new Error("Chrome CDP command timed out"));
        }, 5000);
        pending.set(id, { resolve, reject, timeout });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function evaluate(expression) {
      const result = await command("Runtime.evaluate", { expression, returnByValue: true });
      if (result.exceptionDetails) throw new Error("Browser evaluation failed");
      return result.result.value;
    }
    await callback(command, evaluate);
  } finally {
    socket?.close();
    if (!failed && chrome.exitCode === null) {
      await new Promise((resolve) => {
        chrome.once("exit", resolve);
        chrome.kill();
      });
    }
    await rm(profile, { recursive: true, force: true });
  }
}

test(
  "real browser opens the private link and then signs in again using the home button",
  { skip: process.env.NORA_MOODLE_LIVE !== "1", timeout: 90000 },
  async () => {
    await withChrome(async (command, evaluate) => {
      const browserLogStart = output.length;
      await command("Page.navigate", { url: baseUrl + "/#" + invite });
      const courseCount = () =>
        evaluate(
          'location.pathname === "/test/courses" && !location.hash && Number(document.body.innerText.match(/Курсів:\\s*([1-9][0-9]*)/)?.[1] || 0)',
        );
      let count;
      try {
        count = await until(courseCount, "Private link did not open real Moodle courses");
      } catch (error) {
        const state = await evaluate(
          '({ path: location.pathname, hasFragment: !!location.hash, ready: document.readyState, hasLoginButton: !!document.querySelector(".moodle-test-login-button"), hasAlert: !!document.querySelector("[role=alert]"), hasCoursePage: !!document.querySelector(".test-courses-panel"), scriptCount: document.scripts.length })',
        ).catch(() => null);
        const browserOutput = output.slice(browserLogStart);
        const requests = [];
        for (const match of browserOutput.matchAll(/^(GET|POST) ([^ ]+) (\d{3})/gm)) {
          requests.push([match[1], match[2].split("?")[0], match[3]]);
        }
        console.info("Browser diagnostic:", JSON.stringify({ state, requests }));
        throw error;
      }
      assert.ok(count > 0);
      assert.equal(await evaluate('document.cookie.includes("__nora_test_")'), false);
      await evaluate('document.querySelector(".test-courses-exit").click()');
      await until(
        () =>
          evaluate(
            'location.pathname === "/" && document.querySelector(".moodle-test-login-button")?.disabled === false',
          ),
        "Previously enrolled browser does not have an enabled home button",
      );
      await evaluate('document.querySelector(".moodle-test-login-button").click()');
      const reentry = await until(courseCount, "Home button did not reopen real Moodle courses");
      assert.equal(reentry, count);
      console.info("Browser private link and home-button reentry: PASS; courses:", count);
    });
  },
);
