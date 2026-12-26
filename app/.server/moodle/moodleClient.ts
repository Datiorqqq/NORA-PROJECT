import {
  MoodleDataError,
  MoodleTimeoutError,
  MoodleHttpError,
  MoodleUnavailableError,
} from "./errors";
import axios, { AxiosError } from "axios";
import { parseMoodleUrl } from "./moodleUrl";
export function getEnv(name: string): string {
  const variable = process.env[name];

  if (!variable) {
    throw new Error(`missing env var: ${name}`);
  }
  return variable;
}

export async function callMoodle<T>(
  wsfunction: string,
  extraParams: Record<string, number | number[]> = {},
): Promise<T> {
  const token = getEnv("MOODLE_TOKEN");
  const base = parseMoodleUrl(getEnv("MOODLE_URL"));
  const url = base.origin + "/webservice/rest/server.php";
  const params = new URLSearchParams();
  params.append("wstoken", token);
  params.append("wsfunction", wsfunction);
  params.append("moodlewsrestformat", "json");

  for (const [key, value] of Object.entries(extraParams)) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        params.append(`${key}[${i}]`, String(value[i]));
      }
    } else params.append(key, String(value));
  }

  let response;
  try {
    response = await axios.post(url, params, { timeout: 5000, maxRedirects: 0 });
  } catch (error) {
    if (error instanceof AxiosError) {
      switch (error.code) {
        case "ECONNABORTED":
        case "ETIMEDOUT":
          throw new MoodleTimeoutError(wsfunction, error);
        default:
          if (error.response) {
            throw new MoodleHttpError(wsfunction, error.response.status);
          }
      }
    }
    throw new MoodleUnavailableError(wsfunction, error);
  }
  const data = response.data;
  if (!data || typeof data !== "object") {
    throw new MoodleDataError("invalidresponse", "Moodle returned an unexpected response");
  }
  if (data.exception) {
    throw new MoodleDataError(data.errorcode, data.message);
  }
  return data as T;
}
