import { describe, expect, it } from "vitest";

import { bookPeriods } from "./calendar";
import { closeBlockers, closeChecklist, type CloseFacts } from "./periods";

// E24.7 edges (R8): the optional revaluation fact of the close checklist.
const all = bookPeriods("co-sg", 4, 2026);
const facts: CloseFacts = { today: "2026-12-14", pending: 0, drafts: 0, exceptions: 0, placeholders: 0 };
const list = (over: Partial<CloseFacts>) => closeChecklist(all[0]!, all, { ...facts, ...over });
const keys = (over: Partial<CloseFacts>) => list(over).map((i) => i.key);
const BASE = ["order", "ended", "posted", "drafts", "exceptions", "settings"];

describe("R8 the revaluation row", () => {
  it("is left out when the fact is absent or undefined", () => {
    expect(keys({ openingPosted: true })).toEqual([...BASE, "opening"]);
    expect(keys({ openingPosted: true, revaluationProblems: undefined })).toEqual([...BASE, "opening"]);
  });

  it("sits between the settings and the opening row, and last without the opening fact", () => {
    expect(keys({ revaluationProblems: [], openingPosted: true })).toEqual([...BASE, "revaluation", "opening"]);
    expect(keys({ revaluationProblems: [] })).toEqual([...BASE, "revaluation"]);
  });

  it("no problems is Done and blocks nothing", () => {
    expect(list({ revaluationProblems: [] }).at(-1)).toEqual({ key: "revaluation", label: "Foreign payables are revalued", done: true, problems: [] });
    expect(closeBlockers(all[0]!, all, { ...facts, revaluationProblems: [] })).toEqual([]);
  });

  it("a problem is To do, and its sentence blocks between the settings and the opening ones", () => {
    const over = { placeholders: 1, revaluationProblems: ["Not yet."], openingPosted: false };
    expect(list(over).find((i) => i.key === "revaluation")).toMatchObject({ done: false, problems: ["Not yet."] });
    expect(closeBlockers(all[0]!, all, { ...facts, ...over })).toEqual(["1 journal uses a setting the adviser has not confirmed.", "Not yet.", "The opening balances are not posted yet."]);
  });
});
