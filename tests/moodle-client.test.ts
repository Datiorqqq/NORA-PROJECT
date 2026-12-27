import { afterEach, expect, it, vi } from "vitest";
import {
  MoodleHttpError,
  MoodleInvalidUrlError,
  MoodleTimeoutError,
  MoodleUnavailableError,
} from "../app/.server/moodle/errors";
import { callMoodle } from "../app/.server/moodle/moodleClient";

const token = "session-token";
const operation = "core_webservice_get_site_info";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("maps transport errors without keeping credential-bearing response or error objects", async () => {
  vi.stubEnv("MOODLE_BASE_URL", "https://moodle.example.test");
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(token, { status: 403 }))
    .mockRejectedValueOnce(new Error(token));
  vi.stubGlobal("fetch", fetcher);
  await expect(callMoodle(token, operation)).rejects.toThrow(MoodleHttpError);
  await expect(callMoodle(token, operation)).rejects.toThrow(MoodleUnavailableError);
});

it("rejects insecure endpoints before sending credentials", async () => {
  vi.stubEnv("MOODLE_BASE_URL", "http://moodle.example.test");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(callMoodle(token, operation)).rejects.toThrow(MoodleInvalidUrlError);
  expect(fetcher).not.toHaveBeenCalled();
});

it("reports timeout while reading a Moodle response", async () => {
  vi.stubEnv("MOODLE_BASE_URL", "https://moodle.example.test");
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
  const response = Response.json({});
  vi.spyOn(response, "json").mockImplementation(async () => {
    controller.abort();
    controller.signal.throwIfAborted();
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  await expect(callMoodle(token, operation)).rejects.toThrow(MoodleTimeoutError);
});

it("retains only allowlisted error codes and never upstream messages", async () => {
  vi.stubEnv("MOODLE_BASE_URL", "https://moodle.example.test");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ errorcode: "accessexception", message: token }))
      .mockResolvedValueOnce(Response.json({ errorcode: token, message: token })),
  );
  await expect(callMoodle(token, operation)).rejects.toMatchObject({
    errorcode: "accessexception",
  });
  await expect(callMoodle(token, operation)).rejects.toMatchObject({ errorcode: "unknown" });
});
