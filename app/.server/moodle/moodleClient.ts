import { MoodleDataError, MoodleHttpError, MoodleTimeoutError, MoodleUnavailable } from "./errors";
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
  const signal = AbortSignal.timeout(5000);
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", body: params, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new MoodleTimeoutError(wsfunction, error);
    }
    throw new MoodleUnavailable(wsfunction, error);
  }
  if (!response.ok) {
    throw new MoodleHttpError(wsfunction, response.status);
  }

  const data = await response.json();

  if (data.exception) {
    throw new MoodleDataError(data.errorcode, data.message);
  }
  return data as T;
}
