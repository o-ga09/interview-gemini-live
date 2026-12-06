import { describe, expect, it } from "vitest";
import type { Usage } from "./api/types";
import { toUsageView, usageNotice } from "./usage";

const base: Usage = {
  month: "2026-12",
  timezone: "Asia/Tokyo",
  sessionCount: 2,
  totalSeconds: 3600,
  sessions: [],
  limits: { maxSessionSeconds: 1800, monthlyLimitSeconds: 18000, alertRatio: 0.8 },
  status: "ok",
};

describe("toUsageView", () => {
  it("秒を分にし、上限に対する使用率を出す", () => {
    expect(toUsageView(base)).toEqual({
      usedMinutes: 60,
      limitMinutes: 300,
      sessionMaxMinutes: 30,
      percent: 20,
      status: "ok",
      sessionCount: 2,
    });
  });

  it("上限が未設定なら使用率は null", () => {
    const v = toUsageView({
      ...base,
      limits: { maxSessionSeconds: null, monthlyLimitSeconds: null, alertRatio: 0.8 },
      status: "unlimited",
    });
    expect(v).toMatchObject({ limitMinutes: null, sessionMaxMinutes: null, percent: null });
  });

  it("上限を超えても使用率は 100 で頭打ち", () => {
    expect(toUsageView({ ...base, totalSeconds: 36000, status: "exceeded" }).percent).toBe(100);
  });
});

describe("usageNotice", () => {
  it.each([
    { name: "ok は出さない", status: "ok" as const, want: null },
    { name: "warning は上限に近づいた旨", status: "warning" as const, want: "近づいて" },
    { name: "exceeded は超えた旨(止めない)", status: "exceeded" as const, want: "超えました" },
  ])("$name", ({ status, want }) => {
    const n = usageNotice(toUsageView({ ...base, status }));
    if (want === null) expect(n).toBeNull();
    else expect(n?.title).toContain(want);
  });

  it("上限が未設定なら出さない", () => {
    const view = toUsageView({
      ...base,
      limits: { maxSessionSeconds: null, monthlyLimitSeconds: null, alertRatio: 0.8 },
      status: "unlimited",
    });
    expect(usageNotice(view)).toBeNull();
  });
});
