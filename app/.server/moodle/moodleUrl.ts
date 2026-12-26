import { MoodleInvalidUrlError } from "./errors";
export function parseMoodleUrl(moodleUrl: string): URL {
  let base: URL;
  try {
    base = new URL(moodleUrl);
  } catch {
    throw new MoodleInvalidUrlError();
  }
  if (base.protocol !== "https:") {
    throw new MoodleInvalidUrlError();
  }
  return base;
}
