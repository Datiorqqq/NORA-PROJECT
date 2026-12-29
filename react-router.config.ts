import type { Config } from "@react-router/dev/config";
import { qaActionHosts } from "./qa-action-origins";

export default {
  ssr: true,
  allowedActionOrigins: qaActionHosts(process.env.RAILWAY_ENVIRONMENT_NAME),
} satisfies Config;
