import type { Config } from "@react-router/dev/config";

export default {
  ssr: true,
  allowedActionOrigins: ["nora.qdip.ai", "nora-web-qa.up.railway.app"],
} satisfies Config;
