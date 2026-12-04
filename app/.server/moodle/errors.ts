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

export class MoodleTimeoutError extends Error {
  constructor(
    public wsfunction: string,
    cause: unknown,
  ) {
    super(`Moodle timeout error ${wsfunction}`, { cause });
    this.name = "MoodleTimeoutError";
  }
}

export class MoodleUnavailableError extends Error {
  constructor(
    public wsfunction: string,
    cause: unknown,
  ) {
    super(`Moodle API unavailable in ${wsfunction}`, { cause });
    this.name = "MoodleUnavailableError";
  }
}
