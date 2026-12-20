import { describe, it, expect } from "vitest";
import { relativeTime } from "../format";

describe("relativeTime", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  it("formats seconds/minutes/hours/days in French", () => {
    expect(relativeTime("2026-06-01T11:59:30Z", now)).toBe("à l'instant");
    expect(relativeTime("2026-06-01T11:45:00Z", now)).toBe("il y a 15 min");
    expect(relativeTime("2026-06-01T09:00:00Z", now)).toBe("il y a 3 h");
    expect(relativeTime("2026-05-30T12:00:00Z", now)).toBe("il y a 2 j");
  });
  it("returns 'jamais' for null", () => {
    expect(relativeTime(null, now)).toBe("jamais");
  });
});
