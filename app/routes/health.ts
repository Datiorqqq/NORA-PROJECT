// GET /health is a public Node-runtime smoke check.
export function loader() {
  const headers = new Headers({ "Cache-Control": "no-store" });
  // Railway supplies these for GitHub-triggered deployments. Never expose credentials.
  if (process.env.RAILWAY_GIT_COMMIT_SHA) {
    headers.set("X-Nora-Git-Sha", process.env.RAILWAY_GIT_COMMIT_SHA);
  }
  if (process.env.RAILWAY_GIT_BRANCH) {
    headers.set("X-Nora-Git-Branch", process.env.RAILWAY_GIT_BRANCH);
  }

  return Response.json({ service: "nora", status: "ok" }, { headers });
}
