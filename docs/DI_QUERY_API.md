# DI query API (#30)

Planned POST `/api/di/query`. Not registered until #7 provides verified Moodle identity and #8 provides a per-session connector; a signed Nora student ID or the global PoC token is not enough. The implementation is `createDiAction` in `app/.server/di/query-action.ts`. Authorization returns a request-scoped function for the current student's normalized dataset and a nonnegative `omittedCount` from #8; missing or revoked access fails closed. No client-supplied identity, token or Moodle URL. No shared personalized cache. No QDIP or AI fallback.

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

Every response: Cache-Control: private, no-store. Errors contain only a stable error code: 400 invalid_request, 401 unauthorized, 403 forbidden, 405 method_not_allowed, 413 payload_too_large, 415 unsupported_media_type, 502 moodle_data_error, 503 unavailable, 504 moodle_timeout, 500 internal_error. A confirmed empty dataset is successful. For an incomplete dataset, factual results retain the authorized available rows with `status: insufficient_data` and `moodle_omitted:N` in warnings. Planning returns `status: insufficient_data`, `plan: null` until complete coverage is available. Raw upstream warning messages never reach the response. Failed requests are explicit errors.

## Integration gate

Fixture tests exercise the real #28 types, #29 algorithms and #8 mapper. The latest #31 snapshot is present temporarily in the feature branch only. Its `MoodleAssignmentResult` provides `assignments` and `omitted`; the adapter passes the mapped assignments and `omitted.count` to the action. Do not merge this branch before the student's own #31 is merged, the diff is reconciled, #7 and the per-user #8 access contract are available, and real isolation and integration checks pass. No changes to student branches, UI or README.
