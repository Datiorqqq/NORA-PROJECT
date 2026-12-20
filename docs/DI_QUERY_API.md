# DI query API (#30)

QA PoC: POST `/test/di/query` with the existing invite-bound, expiring QA session. The test Moodle token stays server-side, tied to the single approved test account. The personal `/api/di/query` route remains disabled pending the multi-user pilot (#6/#7/#8); no global-token fallback for personal authentication. `createDiAction` accepts a request-scoped authorized normalized dataset and a nonnegative `omittedCount`. No client-supplied identity, token or Moodle URL. No shared personalized cache. No QDIP or AI fallback.

## Request

Content-Type: application/json. Maximum 64 KiB of actual UTF-8 bytes. Strict object fields. Factual queries use the merged #28 discriminator `kind`; responses retain `operation`. For example:

```json
{"kind":"by_day","localDate":"2026-12-07","timezone":"Europe/Warsaw","limit":10}
```

Other kinds: upcoming, past_deadlines, priority, by_course (requires courseId). Optional limit is a positive safe integer. Default timezone for non-calendar-day facts is UTC.

Planning uses a separate request shape:
```json
{
  "kind": "study_plan",
  "timezone": "Europe/Warsaw",
  "horizonEndUtc": "2026-12-08T17:00:00Z",
  "availability": [{"startUtc":"2026-12-08T15:00:00Z","endUtc":"2026-12-08T17:00:00Z"}],
  "tasks": [
    {"courseId":"1","assignmentId":"2","requirement":"required","remainingMinutes":45,"prerequisites":[]}
  ]
}
```

Tasks are an explicit selection of work; each key and prerequisite must belong to the authorized Moodle dataset. Deadlines are taken from Moodle only. Requirement (required/completed/unknown) is student-confirmed, not inferred from submission status. Unknown duration, dependencies or availability use null; [] means known empty. Availability is net free time, excluding occupied intervals. Dependencies marked completed are removed; unresolved prerequisites are reported, not guessed. The local solver supports at most 15 fully specified tasks, one resource, minute resolution and no fixed future blocks. Other constraints are not accepted by this version.

## Response

Factual response is the #28 DiResult. Planning returns operation, status, asOfUtc, timezone, source, warnings and plan (null when requirement is unknown). The plan includes blocks, selectedIds, deferred reasons, capacity and method/objective; taskId is JSON.stringify([courseId, assignmentId]). Statuses: ok, partial, insufficient_data, unsupported. No prediction of actual academic outcomes.

Every response: Cache-Control: private, no-store. Errors contain only a stable error code: 400 invalid_request, 401 unauthorized, 403 forbidden, 405 method_not_allowed, 413 payload_too_large, 415 unsupported_media_type, 429 too_many_requests, 502 moodle_data_error, 503 unavailable, 504 moodle_timeout, 500 internal_error. A confirmed empty dataset is successful. For an incomplete dataset, factual results retain the authorized available rows with `status: insufficient_data` and `moodle_omitted:N` in warnings. Planning returns `status: insufficient_data`, `plan: null` until complete coverage is available. Raw upstream warning messages never reach the response. Failed requests are explicit errors.

## Integration gate

The owner-approved PoC uses one test account and a private QA invitation. Existing QA session checks, logout, expiry, partial-data handling, credential redaction and real read-only integration remain required. The personal connector from #58 is synchronized for the future multi-student pilot; #31 is superseded, not merged separately. The existing QA Overview uses the same deterministic deadline engine, without changing its visual layout. Real two-student SSO/revocation is deferred until the pilot, not claimed verified.
