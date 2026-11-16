import { describe, expect, it } from "vitest";
import { formatDate, formatMonth, monthKey } from "./dates";

describe("dates", () => {
  it("formats month and date without shifting the day", () => {
    expect(monthKey("2026-09-10T16:24")).toBe("2026-09");
    expect(formatMonth("2026-09")).toBe("September 2026");
    expect(formatDate("2026-09-01T00:00")).toBe("1 September 2026");
  });
});
