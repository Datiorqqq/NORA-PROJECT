import axios from "axios";
import { it } from "vitest";
import { createDiAction } from "../app/.server/di/query-action";
import { checkedAssignments } from "../app/.server/di/query-service";
import { mapAssignment } from "../app/.server/moodle/mappers";
import {
  MoodleDataError,
  MoodleHttpError,
  MoodleTimeoutError,
  MoodleUnavailableError,
} from "../app/.server/moodle/errors";

const origin = "https://e-test.lnu.edu.ua";
const endpoint = origin + "/webservice/rest/server.php";
const functions = [
  "core_webservice_get_site_info",
  "core_enrol_get_users_courses",
  "mod_assign_get_assignments",
];

function safeFailure(error: unknown): string {
  if (error instanceof MoodleHttpError) return `HTTP ${error.status}`;
  if (error instanceof MoodleTimeoutError) return "TIMEOUT";
  if (error instanceof MoodleUnavailableError) {
    const knownCodes = [
      "ECONNRESET",
      "ECONNREFUSED",
      "ENOTFOUND",
      "EAI_AGAIN",
      "ERR_NETWORK",
      "ERR_BAD_RESPONSE",
      "ERR_BAD_REQUEST",
      "ERR_CANCELED",
      "EPIPE",
    ];
    const reason = error.reason;
    return reason && knownCodes.includes(reason)
      ? `NETWORK_UNAVAILABLE:${reason}`
      : "CONNECTOR_WRAPPED_ERROR";
  }
  if (error instanceof MoodleDataError) {
    if (error.errorcode === "invalidtoken") return "INVALID_TOKEN";
    if (["accessexception", "webservice_access_exception"].includes(error.errorcode)) {
      return "ACCESS_DENIED";
    }
    return "MOODLE_API_ERROR";
  }
  return "INVALID_OR_INCOMPLETE_DATA";
}

// Only the authorized test account, explicitly enabled in CI. No public route or login mock.
it.skipIf(process.env.NORA_MOODLE_LIVE !== "1")(
  "real read-only Moodle connector and local DI (one account)",
  async () => {
    let validationFailure: string | undefined;
    function requireSafe(condition: unknown, message: string): asserts condition {
      if (!condition) {
        validationFailure = message;
        throw new Error(message);
      }
    }

    requireSafe(process.env.MOODLE_TOKEN, "MOODLE_TOKEN secret missing");
    requireSafe(process.env.MOODLE_URL === origin, "Unexpected Moodle origin");
    let stage = "connector initialization";
    const seen: string[] = [];
    let userId: number | undefined;
    const courseIds = new Set<number>();
    let returnedCount = 0;
    let warningCount = 0;
    const requestId = axios.interceptors.request.use((config) => {
      requireSafe(config.url === endpoint && config.method === "post", "Unexpected endpoint");
      const params = config.data;
      requireSafe(params instanceof URLSearchParams, "Unexpected request format");
      const operation = params.get("wsfunction");
      requireSafe(operation && functions.includes(operation), "Unexpected operation");
      stage = operation;
      config.maxRedirects = 0;
      config.proxy = false;
      if (operation === functions[1]) {
        requireSafe(params.get("userid") === String(userId), "Wrong identity");
      }
      if (operation === functions[2]) {
        const requested = [...params.entries()]
          .filter(([key]) => key.startsWith("courseids["))
          .map(([, value]) => Number(value));
        requireSafe(
          requested.length === courseIds.size && requested.every((id) => courseIds.has(id)),
          "Wrong courses",
        );
      }
      return config;
    });
    const responseId = axios.interceptors.response.use((response) => {
      const data = response.data;
      requireSafe(data && typeof data === "object", "Unexpected response");
      if (data.exception) return response;
      if (stage === functions[2]) {
        requireSafe(Array.isArray(data.courses), "Invalid assignment response");
        let returnedAssignments = 0;
        let coursesWithAssignments = 0;
        let withDeadline = 0;
        for (const course of data.courses) {
          requireSafe(courseIds.has(course.id), "Unexpected course");
          requireSafe(Array.isArray(course.assignments), "Invalid assignments");
          returnedAssignments += course.assignments.length;
          if (course.assignments.length > 0) coursesWithAssignments++;
          for (const assignment of course.assignments) {
            requireSafe(assignment && typeof assignment === "object", "Invalid assignment");
            requireSafe(assignment.course === course.id, "Assignment course mismatch");
            if (Number.isSafeInteger(assignment.duedate) && assignment.duedate > 0) withDeadline++;
          }
        }
        returnedCount = returnedAssignments;
        console.info("Moodle assignment totals", {
          enrolledCourses: courseIds.size,
          returnedCourses: data.courses.length,
          coursesWithAssignments,
          returnedAssignments,
          withDeadline,
        });
      }
      if (stage === functions[2] && Array.isArray(data.warnings) && data.warnings.length > 0) {
        warningCount = data.warnings.length;
        // Log only aggregate diagnostics and allowlisted classifications, never IDs or messages.
        const scopes = { course: 0, module: 0, other: 0 };
        const reasons = new Set<string>();
        for (const warning of data.warnings) {
          if (warning?.item === "course") scopes.course++;
          else if (warning?.item === "module") scopes.module++;
          else scopes.other++;

          const message = typeof warning?.message === "string" ? warning.message : "";
          if (message.includes("No access rights in module context")) {
            reasons.add("MODULE_ACCESS_DENIED");
          } else if (message.includes("No access rights in course context")) {
            reasons.add("COURSE_ACCESS_DENIED");
          } else {
            reasons.add("OTHER_OR_LOCALIZED");
          }
        }
        console.info("Moodle warning scopes", scopes, [...reasons]);
      }
      requireSafe(
        !("warnings" in data) || Array.isArray(data.warnings),
        "Invalid warning shape",
      );
      if (stage === functions[0]) {
        requireSafe(Number.isSafeInteger(data.userid) && data.userid > 0, "Invalid identity");
        userId = data.userid;
      } else if (stage === functions[1]) {
        requireSafe(Array.isArray(data), "Invalid courses");
        for (const course of data) {
          requireSafe(Number.isSafeInteger(course.id) && course.id > 0, "Invalid course");
          courseIds.add(course.id);
        }
      } else {
        requireSafe(Array.isArray(data.courses), "Invalid assignment response");
        for (const course of data.courses) {
          requireSafe(courseIds.has(course.id), "Unexpected course");
          requireSafe(Array.isArray(course.assignments), "Invalid assignments");
          for (const assignment of course.assignments) {
            requireSafe(assignment && typeof assignment === "object", "Invalid assignment");
            requireSafe(assignment.course === course.id, "Assignment course mismatch");
            requireSafe(
              Number.isSafeInteger(assignment.id) && assignment.id > 0,
              "Invalid assignment ID",
            );
            requireSafe(
              Number.isSafeInteger(assignment.cmid) && assignment.cmid > 0,
              "Invalid course module ID",
            );
            requireSafe(typeof assignment.name === "string", "Invalid assignment name");
            requireSafe(
              Number.isSafeInteger(assignment.duedate) && assignment.duedate >= 0,
              "Invalid assignment deadline",
            );
          }
        }
      }
      seen.push(stage);
      console.info("Moodle read-only PASS:", stage);
      return response;
    });

    try {
      const { getOwnAssignments } = await import("../app/.server/moodle/connector");
      const raw = await getOwnAssignments();
      requireSafe(
        seen.includes(functions[0]) && seen.includes(functions[1]),
        "Missing identity/courses",
      );
      if (!courseIds.size) {
        console.info("NO_COURSES: assignment integration not exercised");
        return;
      }
      requireSafe(seen.includes(functions[2]), "Missing assignment response");
      stage = "mapping and DI";
      requireSafe(raw.assignments.length === returnedCount, "Connector lost assignments");
      requireSafe(raw.omitted.count === warningCount, "Connector lost warning count");
      const assignments = checkedAssignments(
        raw.assignments.map((row) => mapAssignment(row, origin)),
        origin,
      );
      const asOf = new Date();
      const action = createDiAction({
        authorize: async () => ({
          status: "authorized",
          moodleOrigin: origin,
          loadOwnAssignments: async () => ({ assignments, omittedCount: raw.omitted.count }),
        }),
        now: () => asOf,
      });
      const response = await action({
        request: new Request("https://nora.example.test/api/di/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "upcoming" }),
        }),
      });
      requireSafe(response.status === 200, "DI failed");
      requireSafe(
        response.headers.get("Cache-Control") === "private, no-store",
        "Missing no-store",
      );
      const result = await response.json();
      const expected = assignments.filter(
        (row) => row.dueAtUtc !== null && Date.parse(row.dueAtUtc) >= asOf.getTime(),
      );
      requireSafe(
        result.operation === "upcoming" &&
          result.source === "moodle" &&
          (warningCount === 0 ||
            (result.status === "insufficient_data" &&
              result.warnings.includes(`moodle_omitted:${warningCount}`))) &&
          Array.isArray(result.items) &&
          result.items.length === expected.length &&
          expected.every((row) =>
            result.items.some(
              (item: { courseId: string; assignmentId: string; dueAtUtc: string }) =>
                item.courseId === row.courseId &&
                item.assignmentId === row.assignmentId &&
                item.dueAtUtc === row.dueAtUtc,
            ),
          ),
        "DI result mismatch",
      );
      console.info("Moodle → local DI subset PASS", {
        assignments: assignments.length,
        omitted: warningCount,
        status: result.status,
      });
    } catch (error) {
      // Never print Moodle responses, exceptions, IDs, course names or credentials.
      throw new Error(`Live check failed at ${stage}: ${validationFailure ?? safeFailure(error)}`);
    } finally {
      axios.interceptors.request.eject(requestId);
      axios.interceptors.response.eject(responseId);
    }
  },
  30_000,
);

it.skipIf(process.env.NORA_MOODLE_LIVE !== "1")(
  "real calendar read-only access for the current test account",
  async () => {
    const operation = "core_calendar_get_calendar_events";
    const start = Math.floor(Date.now() / 1000);
    if (!process.env.MOODLE_TOKEN || process.env.MOODLE_URL !== origin) {
      throw new Error("Missing authorized test configuration");
    }
    const requestId = axios.interceptors.request.use((config) => {
      if (
        config.url !== endpoint ||
        config.method !== "post" ||
        !(config.data instanceof URLSearchParams) ||
        config.data.get("wsfunction") !== operation
      ) {
        throw new Error("Unexpected calendar request");
      }
      config.maxRedirects = 0;
      config.proxy = false;
      return config;
    });
    try {
      const { callMoodle } = await import("../app/.server/moodle/moodleClient");
      const data = await callMoodle<{ events: unknown[]; warnings?: unknown[] }>(operation, {
        "options[userevents]": 1,
        "options[siteevents]": 0,
        "options[ignorehidden]": 1,
        "options[timestart]": start,
        "options[timeend]": start + 30 * 24 * 60 * 60,
      });
      if (!Array.isArray(data.events) || (data.warnings && data.warnings.length > 0)) {
        throw new Error("Invalid or partial calendar response");
      }
      console.info(
        "Moodle calendar PASS",
        data.events.length ? "nonempty dataset" : "empty dataset",
      );
    } catch (error) {
      throw new Error(`Calendar check failed: ${safeFailure(error)}`);
    } finally {
      axios.interceptors.request.eject(requestId);
    }
  },
  15_000,
);
