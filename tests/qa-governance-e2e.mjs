import assert from "node:assert/strict";

const repository = "Datiorqqq/NORA-PROJECT";
const branch = "main";
const api = `https://api.github.com/repos/${repository}`;
const qaUrl = process.env.QA_URL ?? "https://nora-web-qa.up.railway.app";
const attempts = Number(process.env.QA_E2E_ATTEMPTS ?? 24);
const delayMs = 10_000;
const staleBranches = ["Ai-func", "feat/5-gemini-chat"];
const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "nora-qa-governance-e2e",
  ...(process.env.GITHUB_TOKEN
    ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
    : {}),
};

if (!Number.isInteger(attempts) || attempts < 1 || attempts > 36) {
  throw new Error("QA_E2E_ATTEMPTS must be an integer between 1 and 36");
}

let failures = 0;
async function check(label, assertion) {
  try {
    await assertion();
    console.log(`PASS: ${label}`);
  } catch (error) {
    failures++;
    console.error(`FAIL: ${label}: ${error.message}`);
  }
}

async function github(path) {
  const response = await fetch(`${api}${path}`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 200, `GitHub ${path}: HTTP ${response.status}`);
  return response.json();
}

let expectedSha;
await check("main is protected", async () => {
  const data = await github("/branches/main");
  expectedSha = data.commit?.sha;
  assert.match(expectedSha ?? "", /^[0-9a-f]{40}$/i, "missing main SHA");
  assert.equal(data.protected, true, "main has no branch protection or ruleset");
});

for (const name of staleBranches) {
  await check(`obsolete branch ${name} is absent`, async () => {
    const response = await fetch(`${api}/git/ref/heads/${name}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(
      response.status,
      404,
      `expected HTTP 404 for removed ref; got HTTP ${response.status}`,
    );
  });
}

await check("QA HTTP deployment matches main HEAD", async () => {
  assert.match(expectedSha ?? "", /^[0-9a-f]{40}$/i, "main SHA unavailable");
  let diagnostic = "no response";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(new URL("/health", qaUrl), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
      const sha = response.headers.get("X-Nora-Git-Sha");
      const sourceBranch = response.headers.get("X-Nora-Git-Branch");
      const payload = response.ok ? await response.json() : null;
      if (
        response.status === 200 &&
        payload?.service === "nora" &&
        payload?.status === "ok" &&
        response.headers.get("Cache-Control") === "no-store" &&
        sourceBranch === branch &&
        sha === expectedSha
      ) {
        return;
      }
      diagnostic = `HTTP ${response.status}; branch=${sourceBranch}; sha=${sha}; expected=${expectedSha}`;
    } catch (error) {
      diagnostic = error.message;
    }
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error(diagnostic);
});

if (failures) process.exitCode = 1;
