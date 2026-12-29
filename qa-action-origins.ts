export function qaActionHosts(environment: string | undefined) {
  const hosts = ["nora.qdip.ai", "nora-web-qa.up.railway.app"];
  // Railway forwards the public browser origin to the app's internal HTTP listener.
  if (environment === "pr-55") hosts.push("thriving-radiance-pr-55.up.railway.app");
  if (environment === "pr-56") hosts.push("thriving-radiance-pr-56.up.railway.app");
  if (environment === "pr-57") hosts.push("thriving-radiance-pr-57.up.railway.app");
  if (environment === "pr-59") hosts.push("thriving-radiance-pr-59.up.railway.app");
  return hosts;
}
