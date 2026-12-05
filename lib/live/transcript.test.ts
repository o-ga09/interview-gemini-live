import { describe, expect, it } from "vitest";
import { applyChunk, closeOpen, emptyTranscript } from "./transcript";

describe("applyChunk / closeOpen", () => {
  it("同じ話者の断片は 1 つの吹き出しにまとめる", () => {
    let s = applyChunk(emptyTranscript, "interviewer", "本日は");
    s = applyChunk(s, "interviewer", "よろしく");
    expect(s.messages).toEqual([{ id: "0", speaker: "interviewer", text: "本日はよろしく" }]);
  });

  it("話者が変わると新しい吹き出しになる", () => {
    let s = applyChunk(emptyTranscript, "interviewer", "質問です");
    s = applyChunk(s, "user", "回答です");
    s = applyChunk(s, "interviewer", "次の質問");
    expect(s.messages.map((m) => [m.id, m.speaker])).toEqual([
      ["0", "interviewer"],
      ["1", "user"],
      ["2", "interviewer"],
    ]);
  });

  it("ターンの区切りのあとは、同じ話者でも新しい吹き出しになる", () => {
    let s = applyChunk(emptyTranscript, "interviewer", "一つ目");
    s = closeOpen(s);
    s = applyChunk(s, "interviewer", "二つ目");
    expect(s.messages.map((m) => m.text)).toEqual(["一つ目", "二つ目"]);
  });

  it("空白だけの断片は無視し、先頭の空白は落とす", () => {
    let s = applyChunk(emptyTranscript, "user", "   ");
    expect(s).toBe(emptyTranscript);
    s = applyChunk(s, "user", " はい");
    expect(s.messages[0].text).toBe("はい");
  });

  it("元の状態は書き換えない", () => {
    const a = applyChunk(emptyTranscript, "user", "あ");
    const b = applyChunk(a, "user", "い");
    expect(a.messages[0].text).toBe("あ");
    expect(b.messages[0].text).toBe("あい");
  });
});
