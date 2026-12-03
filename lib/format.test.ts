import { describe, expect, it } from "vitest";
import { formatDuration } from "./format";

describe("formatDuration", () => {
  it("mm:ss に整形する", () => {
    expect(formatDuration(65)).toBe("01:05");
  });
  it("負数は 00:00", () => {
    expect(formatDuration(-3)).toBe("00:00");
  });
});
