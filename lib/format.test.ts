import { describe, expect, it } from "vitest";
import { formatDateJst, formatDuration } from "./format";

describe("formatDuration", () => {
  it("mm:ss に整形する", () => {
    expect(formatDuration(65)).toBe("01:05");
  });
  it("負数は 00:00", () => {
    expect(formatDuration(-3)).toBe("00:00");
  });
});

describe("formatDateJst", () => {
  it("JST の日付にする(UTC の夕方は翌日)", () => {
    expect(formatDateJst("2027-06-02T18:00:00Z")).toBe("2027/06/03");
    expect(formatDateJst("2027-06-02T02:00:00Z")).toBe("2027/06/02");
  });
});
