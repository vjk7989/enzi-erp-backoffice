import { describe, expect, it } from "vitest";

import { bookPeriods, type Period } from "./calendar";
import { closeBlockers, closeChecklist } from "./periods";

const facts = { today: "2026-12-14", pending: 0, drafts: 0, exceptions: 0, placeholders: 0 };
const mk = () => bookPeriods("co-in", 4, 2026);
const close = (p: Period): Period => ({ ...p, status: "closed" });

describe("closeChecklist", () => {
  it("has six rows in order with exact labels when openingPosted is absent", () => {
    const all = mk();
    const items = closeChecklist(all[0]!, all, facts);
    expect(items.map((i) => i.key)).toEqual(["order", "ended", "posted", "drafts", "exceptions", "settings"]);
    expect(items.map((i) => i.label)).toEqual([
      "Earlier months are closed",
      "The month has ended",
      "Everything is posted to the books",
      "No draft journals are waiting",
      "No posting exceptions are open",
      "Adviser settings are confirmed",
    ]);
    expect(items.every((i) => i.done && i.problems.length === 0)).toBe(true);
  });

  it("adds the opening row: Done when posted, To do with its sentence when not", () => {
    const all = mk();
    const yes = closeChecklist(all[0]!, all, { ...facts, openingPosted: true });
    expect(yes).toHaveLength(7);
    expect(yes[6]).toEqual({ key: "opening", label: "Opening balances are posted", done: true, problems: [] });
    const no = closeChecklist(all[0]!, all, { ...facts, openingPosted: false })[6]!;
    expect(no.done).toBe(false);
    expect(no.problems).toEqual(["The opening balances are not posted yet."]);
  });

  it("lists one order problem per open earlier month", () => {
    const all = mk();
    const order = closeChecklist(all[2]!, all, facts)[0]!;
    expect(order.done).toBe(false);
    expect(order.problems).toEqual([`Close ${all[0]!.id} first; it is still open.`, `Close ${all[1]!.id} first; it is still open.`]);
    expect(closeChecklist(all[2]!, [close(all[0]!), close(all[1]!), all[2]!], facts)[0]!.done).toBe(true);
  });

  it("carries today's sentences for each failing fact", () => {
    const all = mk();
    const items = closeChecklist(all[0]!, all, { today: all[0]!.end, pending: 2, drafts: 1, exceptions: 1, placeholders: 3 });
    expect(items.map((i) => i.problems)).toEqual([
      [],
      [`${all[0]!.id} has not ended; it ends on ${all[0]!.end}.`],
      ["2 source events are not posted yet."],
      ["1 draft journal is still unposted."],
      ["1 posting exception is still open."],
      ["3 journals use a setting the adviser has not confirmed."],
    ]);
  });

  it("closeBlockers equals the flattened problems, opening sentence last", () => {
    const all = mk();
    const f = { today: all[2]!.end, pending: 1, drafts: 0, exceptions: 0, placeholders: 1 };
    const rows = closeChecklist(all[2]!, all, { ...f, openingPosted: false });
    expect(closeBlockers(all[2]!, all, f)).toEqual(closeChecklist(all[2]!, all, f).flatMap((i) => i.problems));
    expect(rows.flatMap((i) => i.problems).at(-1)).toBe("The opening balances are not posted yet.");
  });
});
