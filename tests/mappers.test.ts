import { describe, expect, it } from "vitest";
import { dueDateToUTC } from "../app/.server/moodle/mappers";

describe("dueDateToUtc", () => {
    it("returns null when duedate is 0", () => {
        expect(dueDateToUTC(0)).toBeNull();
    });

    it("returns null when duedate is missing", () => {
        expect(dueDateToUTC(null)).toBeNull();
        expect(dueDateToUTC(undefined)).toBeNull();
    });

    it("converts unix seconds to a UTC string", () => {
        expect(dueDateToUTC(1764583200)).toBe("2025-12-01T10:00:00.000Z");
    });
});