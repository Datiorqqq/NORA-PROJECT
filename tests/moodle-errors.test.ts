import { expect, it } from "vitest";
import { AxiosError } from "axios";
import { inspect } from "node:util";
import { MoodleTimeoutError } from "../app/.server/moodle/errors";

it("does not leak the token in the error output", () => {
  const axiosError = new AxiosError("timeout of 5000ms exceeded", "ECONNABORTED", {
    data: "wstoken=SUPER_SECRET_TOKEN",
  } as never);
  const error = new MoodleTimeoutError("core_enrol_get_users_courses", axiosError);

  const text = inspect(error, { depth: null });

  expect(text).not.toContain("SUPER_SECRET_TOKEN");
  expect(error.reason).toBe("ECONNABORTED");
});
