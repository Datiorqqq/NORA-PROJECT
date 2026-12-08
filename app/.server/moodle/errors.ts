import { AxiosError } from "axios";
export function safeReason(cause: unknown): string | undefined {
  if (cause instanceof AxiosError) {
    return cause.code;
  } else return undefined;
}
export class MoodleHttpError extends Error {
  constructor(
    public wsfunction: string,
    public status: number,
  ) {
    super(`Moodle HTTP error ${status} in ${wsfunction}`);
    this.name = "MoodleHttpError";
  }
}

export class MoodleDataError extends Error {
  constructor(
    public errorcode: string,
    public moodleMessage: string,
  ) {
    super(`Moodle data error ${errorcode}: ${moodleMessage}`);
    this.name = "MoodleDataError";
  }
}
export class MoodlePartialDataError extends Error {
  constructor(public warningCodes: string[]) {
    super(`Moodle returned partial data: ${warningCodes.join(", ")}`);
    this.name = "MoodlePartialDataError";
  }
}
export class MoodleTimeoutError extends Error {
  reason?: string;
  constructor(
    public wsfunction: string,
    cause: unknown,
  ) {
    super(`Moodle timeout error ${wsfunction}`);
    this.name = "MoodleTimeoutError";
    this.reason = safeReason(cause);
  }
}

export class MoodleUnavailableError extends Error {
  reason?: string;
  constructor(
    public wsfunction: string,
    cause: unknown,
  ) {
    super(`Moodle API unavailable in ${wsfunction}`);
    this.name = "MoodleUnavailableError";
    this.reason = safeReason(cause);
  }
}
export class MoodleInvalidUrlError extends Error {
  constructor() {
    super("Moodle URL must be a valid https URL");
    this.name = "MoodleInvalidUrlError";
  }
}
