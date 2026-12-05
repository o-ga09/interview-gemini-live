import { describe, expect, it } from "vitest";
import { LiveError } from "./live/live-error";
import { canEnd, clockRunning, inInterview, phaseOnStatus } from "./practice-phase";

describe("phaseOnStatus", () => {
  const err = { phase: "error", error: new LiveError("disconnected", true) } as const;

  it.each([
    { from: "live", status: { phase: "reconnecting" }, to: "reconnecting" },
    { from: "reconnecting", status: { phase: "live" }, to: "live" },
    { from: "live", status: err, to: "error" },
    { from: "reconnecting", status: err, to: "error" },
    { from: "error", status: { phase: "reconnecting" }, to: "reconnecting" },
    { from: "error", status: { phase: "live" }, to: "live" },
  ] as const)("$from + $status.phase → $to", ({ from, status, to }) => {
    expect(phaseOnStatus(from, status)).toBe(to);
  });

  it.each(["ready", "connecting", "ending", "done"] as const)(
    "%s では接続の通知を無視する(終了処理中に面接中へ戻さない)",
    (from) => {
      expect(phaseOnStatus(from, { phase: "live" })).toBe(from);
      expect(phaseOnStatus(from, err)).toBe(from);
    },
  );
});

describe("phase の述語", () => {
  it("面接画面を出すのは接続中より後", () => {
    expect(inInterview("ready")).toBe(false);
    expect(inInterview("connecting")).toBe(false);
    for (const p of ["live", "reconnecting", "ending", "done", "error"] as const) {
      expect(inInterview(p)).toBe(true);
    }
  });

  it("終了できるのは面接中・再接続中・エラー(接続が切れても記録は保存できる)", () => {
    expect(
      ["ready", "connecting", "live", "reconnecting", "ending", "done", "error"].filter((p) =>
        canEnd(p as never),
      ),
    ).toEqual(["live", "reconnecting", "error"]);
  });

  it("経過時間が進むのは面接中で一時停止していないときだけ", () => {
    expect(clockRunning("live", false)).toBe(true);
    expect(clockRunning("live", true)).toBe(false);
    expect(clockRunning("reconnecting", false)).toBe(false);
    expect(clockRunning("error", false)).toBe(false);
  });
});
