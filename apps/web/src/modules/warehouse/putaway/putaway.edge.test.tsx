// S4.2.1 edges: the /warehouse/putaway screen on the binned seed (plan S4.2.1 AC 1; ADR-035 #2-#3).
import type { UserRole } from "@enzi/domain";
import { binMove, stateChange, type Movement } from "@enzi/domain/stock/ledger";
import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { toast } from "@enzi/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { locationRepo } from "@/src/modules/buying/masters";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { AreaGuard } from "@/src/shell/area-guard";
import { Putaway } from "./putaway";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/warehouse/putaway", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
beforeEach(() => {
  localStorage.clear();
  resetAll();
  vi.restoreAllMocks();
  vi.mocked(toast).mockClear();
});

const BH = "loc-bhiwandi";
const SAGE_M = "Flex Jogger · Sage · M";
const CHARCOAL_L = "Flex Jogger · Charcoal · L";
const ledger = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
const queue = async () => putawayQueue(await ledger(), BH);
const rowOf = async (label: string) => (await screen.findByText(label)).closest("li")!;
const idOf = (role: UserRole) => users.find((u) => u.role === role)!.id;
const AT = "2026-12-11T10:00:00.000Z";

/** Rewrites Bhiwandi's bins (S4.2.2 will edit them on screen; here the repository is edited directly). */
const editBins = async (fn: (bins: { code: string; zone: string; maxPieces?: number; oneStyleColour?: boolean }[]) => unknown[]) => {
  const loc = (await locationRepo.get(BH))!;
  await locationRepo.update(BH, { bins: fn(loc.bins as never) } as never);
};
const typeBin = async (label: string, code: string) => {
  const li = await rowOf(label);
  fireEvent.click(within(li).getByRole("button", { name: "Other bin" }));
  const field = within(li).getByRole("textbox", { name: `Scan or type a bin for ${label}` });
  fireEvent.change(field, { target: { value: code } });
  fireEvent.keyDown(field, { key: "Enter" });
  return li;
};

describe("queue rows", () => {
  it("lists the 5 unbinned ready rows of the seed with style, colour, size, state, owner, pieces and the suggestion", async () => {
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await rowOf(SAGE_M);
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(within(li).getByText("16 pieces")).toBeInTheDocument();
    expect(within(li).getByText("ready · ENZI India")).toBeInTheDocument();
    expect(within(li).getByText("Suggested: A-02-03 (16)")).toBeInTheDocument();
    // Same style-colour first, by code: Charcoal sits in the untouched A-01-01 (and A-01-02, A-01-06, A-02-02); no bin rules, so one bin takes it all.
    expect(within(await rowOf(CHARCOAL_L)).getByText("Suggested: A-01-01 (58)")).toBeInTheDocument();
  });

  it("a held row is suggested the first empty returns bin and goes there on accept", async () => {
    await ledgerRepo.append(stateChange({ skuId: "sku-flex-jogger-sage-m", locationId: BH, ownerId: "co-in", at: AT, by: "t", refId: "edge-hold", from: "ready", to: "held", qty: 2 }));
    renderAs(<Putaway />, idOf("warehouse"));
    const held = (await screen.findByText("held · ENZI India")).closest("li")!;
    expect(within(held).getByText("Suggested: R-01-03 (2)")).toBeInTheDocument();
    fireEvent.click(within(held).getByRole("button", { name: "Accept suggestion" }));
    await waitFor(async () => expect((await queue()).some((r) => r.state === "held")).toBe(false));
    const moved = (await ledger()).filter((m) => m.kind === "bin-move" && m.state === "held" && m.binId === "R-01-03");
    expect(moved.map((m) => m.qty)).toEqual([2]);
  });

  it("a row with a lot shows the lot and the put-away keeps the lot", async () => {
    await ledgerRepo.append([{ skuId: "sku-flex-jogger-sage-xl", locationId: BH, ownerId: "co-in", lotId: "LOT-EDGE", state: "ready", qty: 3, kind: "opening", at: AT, by: "t", refId: "edge-lot" } as never]);
    renderAs(<Putaway />, idOf("warehouse"));
    const li = (await screen.findByText("ready · ENZI India · lot LOT-EDGE")).closest("li")!;
    fireEvent.click(within(li).getByRole("button", { name: "Accept suggestion" }));
    await waitFor(async () => expect((await queue()).some((r) => r.lotId === "LOT-EDGE")).toBe(false));
    const into = (await ledger()).filter((m) => m.kind === "bin-move" && m.lotId === "LOT-EDGE" && m.qty > 0);
    expect(into.map((m) => [m.binId, m.qty])).toEqual([["A-02-03", 3]]);
  });

  it("an empty queue says nothing waits for a bin", async () => {
    const all = await ledger();
    for (const [i, r] of putawayQueue(all, BH).entries()) {
      await ledgerRepo.append(binMove({ skuId: r.skuId, locationId: BH, ownerId: r.ownerId, state: r.state, qty: r.qty, toBin: "A-02-03", at: AT, by: "t", refType: "bin-move", refId: `edge-${i}` }));
    }
    renderAs(<Putaway />, idOf("warehouse"));
    expect(await screen.findByText("Nothing waits for a bin.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept suggestion" })).toBeNull();
  });

  it("with no warehouse bins the page says so and offers nothing", async () => {
    await editBins(() => []);
    renderAs(<Putaway />, idOf("warehouse"));
    expect(await screen.findByText("No warehouse has bins yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Accept suggestion", () => {
  it("posts one pair per suggested bin in a single ledger append, then the row leaves the queue", async () => {
    // A-01-01 (27), A-01-02 (5) and A-01-06 (70) are full; A-02-02 holds 33 of 40, so Charcoal L (58) splits: 7 into A-02-02, 51 into the first empty storage bin.
    const caps: Record<string, number> = { "A-01-01": 27, "A-01-02": 5, "A-01-06": 70, "A-02-02": 40 };
    await editBins((bins) => bins.map((b) => (caps[b.code] ? { ...b, maxPieces: caps[b.code] } : b)));
    const spy = vi.spyOn(ledgerRepo, "append");
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await rowOf(CHARCOAL_L);
    expect(within(li).getByText("Suggested: A-02-02 (7), B-02-01 (51)")).toBeInTheDocument();
    fireEvent.click(within(li).getByRole("button", { name: "Accept suggestion" }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const batch = spy.mock.calls[0][0];
    expect(batch.map((m) => [m.binId, m.qty])).toEqual([[undefined, -7], ["A-02-02", 7], [undefined, -51], ["B-02-01", 51]]);
    expect(new Set(batch.map((m) => m.refId)).size).toBe(2);
    expect(batch.every((m) => m.kind === "bin-move" && m.locationId === BH && m.state === "ready" && m.ownerId === "co-in")).toBe(true);
    await waitFor(() => expect(screen.queryByText(CHARCOAL_L)).toBeNull());
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(toast).toHaveBeenCalledWith("The pieces are put away.");
  });

  it("a double click on Accept writes one pair only", async () => {
    const spy = vi.spyOn(ledgerRepo, "append");
    renderAs(<Putaway />, idOf("warehouse"));
    const before = (await ledger()).length;
    const accept = within(await rowOf(SAGE_M)).getByRole("button", { name: "Accept suggestion" });
    fireEvent.click(accept);
    fireEvent.click(accept);
    await waitFor(() => expect(screen.queryByText(SAGE_M)).toBeNull());
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await ledger()).length).toBe(before + 2);
  });

  it("while one row posts, every Accept and Other bin button is disabled", async () => {
    let release!: () => void;
    const real = ledgerRepo.append.bind(ledgerRepo);
    vi.spyOn(ledgerRepo, "append").mockImplementation((b) => new Promise((ok) => (release = () => ok(real(b)))) as Promise<Movement[]>);
    renderAs(<Putaway />, idOf("warehouse"));
    fireEvent.click(within(await rowOf(SAGE_M)).getByRole("button", { name: "Accept suggestion" }));
    await waitFor(() => {
      for (const b of screen.getAllByRole("button", { name: /Accept suggestion|Other bin/ })) expect(b).toBeDisabled();
    });
    release();
    await waitFor(() => expect(screen.queryByText(SAGE_M)).toBeNull());
    expect(screen.getAllByRole("button", { name: "Accept suggestion" }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
  });

  it("when no bin has room at all, Accept is disabled and the sentence shows; nothing is written", async () => {
    // Only bins that already hold stock remain, each capped at 1 piece: no room anywhere.
    await editBins((bins) => bins.filter((b) => !b.code.startsWith("B-02") && !["R-01-03", "R-01-04"].includes(b.code)).map((b) => ({ ...b, maxPieces: 1 })));
    const spy = vi.spyOn(ledgerRepo, "append");
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await rowOf(SAGE_M);
    expect(within(li).getByText("No suggested bin. No bin has room for 16 of 16 pieces.")).toBeInTheDocument();
    const accept = within(li).getByRole("button", { name: "Accept suggestion" });
    expect(accept).toBeDisabled();
    fireEvent.click(accept);
    expect(spy).not.toHaveBeenCalled();
  });

  it("when only part fits, the error shows next to the parts; Accept puts the parts away and the rest stays queued", async () => {
    await editBins((bins) => bins.map((b) => ({ ...b, maxPieces: 1 })));
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await rowOf(SAGE_M);
    expect(within(li).getByText("Suggested: B-02-01 (1), B-02-02 (1), B-02-03 (1), B-02-04 (1) No bin has room for 12 of 16 pieces.")).toBeInTheDocument();
    fireEvent.click(within(li).getByRole("button", { name: "Accept suggestion" }));
    await waitFor(async () => expect((await queue()).find((r) => r.skuId === "sku-flex-jogger-sage-m")?.qty).toBe(12));
    expect(await within(await rowOf(SAGE_M)).findByText("12 pieces")).toBeInTheDocument();
  });

  it("a stale suggestion (the pieces were put away elsewhere meanwhile) is refused by the ledger, shown on the row, and writes nothing", async () => {
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await rowOf(SAGE_M);
    // Another device puts the same 16 pieces away after this screen loaded.
    await ledgerRepo.append(binMove({ skuId: "sku-flex-jogger-sage-m", locationId: BH, ownerId: "co-in", state: "ready", qty: 16, toBin: "A-02-03", at: AT, by: "other", refType: "bin-move", refId: "edge-other" }));
    const before = (await ledger()).length;
    fireEvent.click(within(li).getByRole("button", { name: "Accept suggestion" }));
    const alert = await within(li).findByRole("alert");
    expect(alert.textContent).not.toBe("");
    expect(alert.textContent).not.toBe("The pieces could not be put away.");
    expect((await ledger()).length).toBe(before);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("Other bin", () => {
  it("accepts a lowercase code with spaces around it and resolves it to the real bin", async () => {
    renderAs(<Putaway />, idOf("warehouse"));
    await typeBin(SAGE_M, "  a-02-03  ");
    await waitFor(() => expect(screen.queryByText(SAGE_M)).toBeNull());
    const into = (await ledger()).filter((m) => m.kind === "bin-move" && m.skuId === "sku-flex-jogger-sage-m" && m.qty > 0 && m.at > "2026-12-11T02");
    expect(into.map((m) => [m.binId, m.qty])).toEqual([["A-02-03", 16]]);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("a storage row typed into a returns bin (lowercase) is refused as the wrong zone and writes nothing", async () => {
    renderAs(<Putaway />, idOf("warehouse"));
    const before = (await ledger()).length;
    const li = await typeBin(SAGE_M, "r-01-03");
    expect(await within(li).findByText("This bin is in the wrong zone: ready stock goes to a storage zone.")).toBeInTheDocument();
    expect((await ledger()).length).toBe(before);
    expect(within(li).getByRole("textbox")).toBeInTheDocument();
  });

  it("an unknown bin code is refused and writes nothing", async () => {
    renderAs(<Putaway />, idOf("warehouse"));
    const before = (await ledger()).length;
    const li = await typeBin(SAGE_M, "ZZ-99-99");
    expect(await within(li).findByText("Choose bins that belong to this place.")).toBeInTheDocument();
    expect((await ledger()).length).toBe(before);
  });

  it("a bin of another place is refused and writes nothing", async () => {
    const store = (await locationRepo.get("loc-store-bandra"))!;
    await locationRepo.update("loc-store-bandra", { zones: [{ code: "S", name: "Shop floor", kind: "storage" }], bins: [{ code: "S-01-01", zone: "S" }] } as never);
    expect(store.id).toBe("loc-store-bandra");
    renderAs(<Putaway />, idOf("warehouse"));
    const before = (await ledger()).length;
    const li = await typeBin(SAGE_M, "s-01-01");
    expect(await within(li).findByText("Choose bins that belong to this place.")).toBeInTheDocument();
    expect((await ledger()).length).toBe(before);
  });

  it("a typed bin without room is refused in one sentence", async () => {
    await editBins((bins) => bins.map((b) => (b.code === "A-02-03" ? { ...b, maxPieces: 40 } : b)));
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await typeBin(SAGE_M, "A-02-03");
    expect(await within(li).findByText("Bin A-02-03 has room for 5 more pieces, not 16.")).toBeInTheDocument();
  });

  it("a typed one-style-colour bin holding another style-colour is refused", async () => {
    await editBins((bins) => bins.map((b) => (b.code === "A-01-06" ? { ...b, oneStyleColour: true } : b)));
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await typeBin(SAGE_M, "a-01-06");
    expect(await within(li).findByText("Bin A-01-06 holds one style and colour only.")).toBeInTheDocument();
  });

  it("Enter on a blank or spaces-only field does nothing", async () => {
    const spy = vi.spyOn(ledgerRepo, "append");
    renderAs(<Putaway />, idOf("warehouse"));
    await typeBin(SAGE_M, "   ");
    expect(spy).not.toHaveBeenCalled();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });

  it("Other bin toggles the field closed on a second click", async () => {
    renderAs(<Putaway />, idOf("warehouse"));
    const li = await rowOf(SAGE_M);
    fireEvent.click(within(li).getByRole("button", { name: "Other bin" }));
    expect(within(li).getByRole("textbox")).toBeInTheDocument();
    fireEvent.click(within(li).getByRole("button", { name: "Other bin" }));
    expect(within(li).queryByRole("textbox")).toBeNull();
  });
});

describe("roles", () => {
  it.each(["warehouse", "founder"] as const)("%s can accept and type a bin", async (role) => {
    renderAs(<Putaway />, idOf(role));
    expect(await screen.findAllByRole("button", { name: "Accept suggestion" })).toHaveLength(5);
    expect(screen.getAllByRole("button", { name: "Other bin" })).toHaveLength(5);
    expect(screen.queryByText("You can view this but not change it.")).toBeNull();
  });

  it.each(["qc", "auditor", "sourcing"] as const)("%s sees the queue read-only", async (role) => {
    renderAs(
      <AreaGuard>
        <Putaway />
      </AreaGuard>,
      idOf(role),
    );
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getAllByText(/^Suggested:/)).toHaveLength(5);
    expect(screen.queryByRole("button", { name: "Accept suggestion" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Other bin" })).toBeNull();
  });

  it.each(["store", "designer", "finance", "support"] as const)("%s gets the access page at /warehouse/putaway", async (role) => {
    renderAs(
      <AreaGuard>
        <Putaway />
      </AreaGuard>,
      idOf(role),
    );
    expect(await screen.findByText("You don't have access to Warehouse.")).toBeInTheDocument();
    expect(screen.queryByText("Put away")).toBeNull();
  });

  it("a store user who reaches the component anyway cannot write: Bhiwandi is not their place", async () => {
    const spy = vi.spyOn(ledgerRepo, "append");
    localStorage.setItem(SESSION_KEY, idOf("store"));
    render(
      <AppProviders>
        <Putaway />
      </AppProviders>,
    );
    const li = await rowOf(SAGE_M);
    // stock.move includes store, so the buttons render; the domain still refuses Bhiwandi for a Bandra store manager.
    fireEvent.click(within(li).getByRole("button", { name: "Accept suggestion" }));
    expect(await within(li).findByText("A store moves stock only at its own place.")).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});
