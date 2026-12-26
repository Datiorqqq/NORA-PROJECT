import { beforeEach, describe, expect, it, vi } from "vitest";
import axios, { AxiosError } from "axios";

vi.hoisted(() => {
  process.env.MOODLE_TOKEN = "test-token";
  process.env.MOODLE_URL = "https://moodle.example";
});

vi.mock("axios", async (importOriginal) => {
  const actual = await importOriginal<typeof import("axios")>();
  return {
    ...actual,
    default: { ...actual.default, post: vi.fn() },
  };
});

import { callMoodle } from "../app/.server/moodle/moodleClient";
import {
  MoodleDataError,
  MoodleHttpError,
  MoodleTimeoutError,
  MoodleUnavailableError,
  MoodleInvalidUrlError,
} from "../app/.server/moodle/errors";

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
describe("callMoodle", () => {
  it("returns response.data on success", async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { userid: 111502 } });

    const result = await callMoodle("core_webservice_get_site_info");

    expect(result).toEqual({ userid: 111502 });
  });

  it("throws MoodleDataError when Moodle returns an exception", async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: { exception: "moodle_exception", errorcode: "invalidtoken", message: "Invalid token" },
    });

    await expect(callMoodle("core_webservice_get_site_info")).rejects.toThrow(MoodleDataError);
  });

  it("throws MoodleTimeoutError on ECONNABORTED", async () => {
    vi.mocked(axios.post).mockRejectedValueOnce(new AxiosError("timeout", "ECONNABORTED"));

    await expect(callMoodle("core_webservice_get_site_info")).rejects.toThrow(MoodleTimeoutError);
  });

  it("throws MoodleHttpError when server answers with a status", async () => {
    vi.mocked(axios.post).mockRejectedValueOnce(
      new AxiosError("fail", "ERR_BAD_RESPONSE", undefined, undefined, { status: 500 } as never),
    );

    await expect(callMoodle("core_webservice_get_site_info")).rejects.toThrow(MoodleHttpError);
  });

  it("throws MoodleUnavailableError when there is no response", async () => {
    vi.mocked(axios.post).mockRejectedValueOnce(new AxiosError("network", "ERR_NETWORK"));

    await expect(callMoodle("core_webservice_get_site_info")).rejects.toThrow(
      MoodleUnavailableError,
    );
  });

  it("throws MoodleUnavailableError for a non-axios error", async () => {
    vi.mocked(axios.post).mockRejectedValueOnce(new Error("boom"));

    await expect(callMoodle("core_webservice_get_site_info")).rejects.toThrow(
      MoodleUnavailableError,
    );
  });
  it("does not send the token over http", async () => {
    vi.stubEnv("MOODLE_URL", "http://moodle.example");

    await expect(callMoodle("core_webservice_get_site_info")).rejects.toThrow(
      MoodleInvalidUrlError,
    );

    expect(axios.post).not.toHaveBeenCalled();
  });
});
