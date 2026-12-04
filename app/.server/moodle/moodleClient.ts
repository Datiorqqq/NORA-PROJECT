import {
  MoodleDataError,
  MoodleTimeoutError,
  MoodleHttpError,
  MoodleUnavailableError,
} from "./errors";
import axios, { AxiosError } from "axios";
function getEnv(name: string): string {
  const variable = process.env[name];

  if (!variable) {
    throw new Error(`missing env var: ${name}`);
  }
  return variable;
}

const token = getEnv("MOODLE_TOKEN");

export async function callMoodle<T>(
  wsfunction: string,
  extraParams: Record<string, number | number[]> = {},
): Promise<T> {
  const url = getEnv("MOODLE_URL") + "/webservice/rest/server.php";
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
    response = await axios.post(url, params, { timeout: 5000 }); //(url, { method: "POST", body: params, signal });
  } catch (error) {
    /* catch (error) {
    if (error instanceof AxiosError && error.code === "ECONNABORTED") {
      throw new MoodleTimeoutError(wsfunction, error);
    }
    if (error instanceof AxiosError && error.response) {
      throw new MoodleHttpError(wsfunction, error.response.status);
    }

    throw new MoodleUnavailableError(wsfunction, error);
  }
  */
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

  if (data.exception) {
    throw new MoodleDataError(data.errorcode, data.message);
  }
  return data as T;
}
