import { createDiAction } from "../.server/di/query-action";
import { getTestMoodleAccess, TEST_MOODLE_ORIGIN } from "../.server/test-moodle-access";

// The existing invite-bound /test cookie is the only access boundary for this PoC.
// Never turn the QA token into a general student session.
export const action = createDiAction({
  async authorize(request) {
    const access = getTestMoodleAccess();
    if (!(await access.hasSession(request))) return { status: "unauthenticated" };
    return {
      status: "authorized",
      moodleOrigin: TEST_MOODLE_ORIGIN,
      loadOwnAssignments: () => access.loadDiDataset(request),
    };
  },
});

export const loader = action;
