export class MoodleHttpError extends Error {
  constructor(
    public wsfunction: string,
    public status: number,
  ) {
    super(`Moodle HTTP error ${status} in ${wsfunction}`);
    this.name = "MoodleHttpError";
  }
}

export type MoodleErrorCode =
  | "invalidtoken"
  | "accessexception"
  | "webservice_access_exception"
  | "unknown";

export class MoodleDataError extends Error {
  constructor(public errorcode: MoodleErrorCode = "unknown") {
    super("Moodle returned an error or an invalid response");
    this.name = "MoodleDataError";
  }
}

export class MoodleTimeoutError extends Error {
  constructor(public wsfunction: string) {
    super(`Moodle timeout in ${wsfunction}`);
    this.name = "MoodleTimeoutError";
  }
}

export class MoodleUnavailableError extends Error {
  constructor(public wsfunction: string) {
    super(`Moodle API unavailable in ${wsfunction}`);
    this.name = "MoodleUnavailableError";
  }
}

export class MoodleInvalidUrlError extends Error {
  constructor() {
    super("Moodle URL must be a valid HTTPS URL");
    this.name = "MoodleInvalidUrlError";
  }
}
