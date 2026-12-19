import { describe, expect, it } from "vitest";

import { bookPeriods, type Period } from "./calendar";
import { closeBlockers, closeChecklist, type CloseFacts } from "./periods";

// E9.4 edges (R3.1-R3.4): the checklist rows, the optional opening fact, and closeBlockers staying byte-identical when it is absent.
const facts: CloseFacts = { today: "2026-12-14", pending: 0, drafts: 0, exceptions: 0, placeholders: 0 };
const mk = () => bookPeriods("co-in", 4, 2026);
const close = (p: Period): Period => ({ ...p, status: "closed" });
const OPENING = "The opening balances are not posted yet.";
const KEYS = ["order", "ended", "posted", "drafts", "exceptions", "settings", "opening"];
const LABELS = [
  "Earlier months are closed",
  "The month has ended",
  "Everything is posted to the books",
  "No draft journals are waiting",
  "No posting exceptions are open",
  "Adviser settings are confirmed",
  "Opening balances are posted",
];

/** closeBlockers as it was before E9.4, kept here as the reference for R3.2. */
function legacyBlockers(period: Period, all: readonly Period[], f: CloseFacts): string[] {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const out: string[] = [];
  for (const p of all) if (p.companyId === period.companyId && p.start < period.start && p.status !== "closed") out.push(`Close ${p.id} first; it is still open.`);
  if (f.today <= period.end) out.push(`${period.id} has not ended; it ends on ${period.end}.`);
  if (f.pending > 0) out.push(`${plural(f.pending, "source event is", "source events are")} not posted yet.`);
  if (f.drafts > 0) out.push(`${plural(f.drafts, "draft journal is", "draft journals are")} still unposted.`);
  if (f.exceptions > 0) out.push(`${plural(f.exceptions, "posting exception is", "posting exceptions are")} still open.`);
  if (f.placeholders > 0) out.push(`${plural(f.placeholders, "journal uses", "journals use")} a setting the adviser has not confirmed.`);
  return out;
}

describe("R3.1 rows, order and labels", () => {
  it("openingPosted true: seven rows in the R3.1 order with the exact labels, all Done", () => {
    const all = mk();
    const items = closeChecklist(all[0]!, all, { ...facts, openingPosted: true });
    expect(items.map((i) => i.key)).toEqual(KEYS);
    expect(items.map((i) => i.label)).toEqual(LABELS);
    expect(items.every((i) => i.done)).toBe(true);
  });

  it("openingPosted false: seven rows, only the opening row is To do, its sentence is the only problem", () => {
    const all = mk();
    const items = closeChecklist(all[0]!, all, { ...facts, openingPosted: false });
    expect(items).toHaveLength(7);
    expect(items.filter((i) => !i.done).map((i) => i.key)).toEqual(["opening"]);
    expect(items.flatMap((i) => i.problems)).toEqual([OPENING]);
  });

  it("the opening row stays last even when every other row fails", () => {
    const all = mk();
    const items = closeChecklist(all[2]!, all, { today: all[2]!.end, pending: 1, drafts: 1, exceptions: 1, placeholders: 1, openingPosted: false });
    expect(items.map((i) => i.key)).toEqual(KEYS);
    expect(items.every((i) => !i.done)).toBe(true);
    expect(items.flatMap((i) => i.problems).at(-1)).toBe(OPENING);
  });
});

describe("R3.2 openingPosted absent keeps today's output", () => {
  const cases: [string, number, Partial<CloseFacts>][] = [
    ["clean first month", 0, {}],
    ["third month, two earlier open, not ended, every count 1", 2, { today: "2026-06-30", pending: 1, drafts: 1, exceptions: 1, placeholders: 1 }],
    ["counts above one", 0, { pending: 2, drafts: 3, exceptions: 4, placeholders: 5 }],
    ["last day itself is not ended", 0, { today: "2026-04-30" }],
  ];
  it.each(cases)("%s: six rows and closeBlockers byte-identical to the pre-E9.4 list", (_name, at, over) => {
    const all = mk();
    const f = { ...facts, ...over };
    const items = closeChecklist(all[at]!, all, f);
    expect(items).toHaveLength(6);
    expect(items.some((i) => i.key === "opening")).toBe(false);
    expect(closeBlockers(all[at]!, all, f)).toEqual(legacyBlockers(all[at]!, all, f));
    expect(JSON.stringify(closeBlockers(all[at]!, all, f))).toBe(JSON.stringify(legacyBlockers(all[at]!, all, f)));
  });

  it("an explicit undefined behaves as absent", () => {
    const all = mk();
    expect(closeChecklist(all[0]!, all, { ...facts, openingPosted: undefined })).toHaveLength(6);
  });

  it("openingPosted true adds no blocker; false appends exactly the one sentence", () => {
    const all = mk();
    const f = { ...facts, today: all[1]!.end, pending: 2 };
    expect(closeBlockers(all[1]!, all, { ...f, openingPosted: true })).toEqual(legacyBlockers(all[1]!, all, f));
    expect(closeBlockers(all[1]!, all, { ...f, openingPosted: false })).toEqual([...legacyBlockers(all[1]!, all, f), OPENING]);
  });
});

describe("row problems and done", () => {
  it("one row carries several problems: two earlier open months, in period order", () => {
    const all = mk();
    const order = closeChecklist(all[2]!, all, facts)[0]!;
    expect(order.problems).toHaveLength(2);
    expect(order.problems).toEqual([`Close ${all[0]!.id} first; it is still open.`, `Close ${all[1]!.id} first; it is still open.`]);
    expect(order.done).toBe(false);
  });

  it("order row ignores closed earlier months, later months and the other book", () => {
    const all = mk();
    const sg = bookPeriods("co-sg", 4, 2026);
    const mixed = [close(all[0]!), all[1]!, all[2]!, all[3]!, ...sg];
    expect(closeChecklist(all[2]!, mixed, facts)[0]!.problems).toEqual([`Close ${all[1]!.id} first; it is still open.`]);
  });

  it("singular and plural at the 1/2 boundary in every count row", () => {
    const all = mk();
    const one = closeChecklist(all[0]!, all, { ...facts, pending: 1, drafts: 1, exceptions: 1, placeholders: 1 }).slice(2).map((i) => i.problems[0]);
    const two = closeChecklist(all[0]!, all, { ...facts, pending: 2, drafts: 2, exceptions: 2, placeholders: 2 }).slice(2).map((i) => i.problems[0]);
    expect(one).toEqual(["1 source event is not posted yet.", "1 draft journal is still unposted.", "1 posting exception is still open.", "1 journal uses a setting the adviser has not confirmed."]);
    expect(two).toEqual(["2 source events are not posted yet.", "2 draft journals are still unposted.", "2 posting exceptions are still open.", "2 journals use a setting the adviser has not confirmed."]);
  });

  it("ended row: the last day is To do, the next day is Done", () => {
    const all = mk();
    const ended = (today: string) => closeChecklist(all[0]!, all, { ...facts, today })[1]!;
    expect(ended(all[0]!.end)).toEqual({ key: "ended", label: "The month has ended", done: false, problems: [`${all[0]!.id} has not ended; it ends on ${all[0]!.end}.`] });
    expect(ended("2026-05-01").done).toBe(true);
  });

  it("done equals no problems on every row, across mixed facts", () => {
    const all = mk();
    const variants: CloseFacts[] = [
      { ...facts, openingPosted: false },
      { ...facts, pending: 3, openingPosted: true },
      { today: all[4]!.end, pending: 0, drafts: 2, exceptions: 0, placeholders: 1, openingPosted: false },
    ];
    for (const f of variants) for (const p of [all[0]!, all[4]!]) for (const i of closeChecklist(p, all, f)) expect(i.done).toBe(i.problems.length === 0);
  });

  it("a closed period still reports its rows; status does not change them", () => {
    const all = mk();
    const f = { ...facts, pending: 1, openingPosted: false };
    const closed = close(all[0]!);
    expect(closeChecklist(closed, [closed, ...all.slice(1)], f)).toEqual(closeChecklist(all[0]!, all, f));
    expect(closeChecklist(closed, [closed, ...all.slice(1)], f)).toHaveLength(7);
  });
});
