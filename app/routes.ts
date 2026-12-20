import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("health", "routes/health.ts"),
  route("test/login", "routes/test-login.ts"),
  route("test/overview", "routes/test-overview.tsx"),
  route("test/di/query", "routes/test-di-query.ts"),
  route("test/deadlines", "routes/test-deadlines.tsx"),
  route("test/courses", "routes/test-courses.tsx"),
  route("test/courses/:courseId", "routes/test-course.tsx"),
  route("api/session-check", "routes/session-check.ts"),
  route("auth/login", "routes/auth-login.ts"),
  route("auth/callback", "routes/auth-callback.ts"),
  route("auth/logout", "routes/auth-logout.ts"),
] satisfies RouteConfig;
