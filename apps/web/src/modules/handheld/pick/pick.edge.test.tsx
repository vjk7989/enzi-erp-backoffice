// S4.3.3 edges: /m/pick, one walker for a transfer batch (useBatchActions().confirm) and online orders (useConfirmPicked).
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

import PickPage from "@/app/(handheld)/m/pick/page";
import HandheldLayout from "@/app/(handheld)/m/layout";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers, saveUsers } from "@/src/data/users";
import { shipmentRepo } from "@/src/modules/selling/shipments/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { OWNER_ID } from "@/src/modules/stock/levels/data";
import { transferRepo } from "@/src/modules/stock/transfers/data";
import { useStartPicking } from "@/src/modules/warehouse/order-picks/data";
import { pickShortRepo } from "@/src/modules/warehouse/pick-shorts/data";
import { transferBatchRepo } from "@/src/modules/warehouse/transfer-batches/data";
import { Pick } from "./pick";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/m/pick",
  useSearchParams: () => new URLSearchParams(),
}));
// No seed role holds only one of the two actions, so a test can take one away from the session.
const denied = vi.hoisted(() => new Set<string>());
vi.mock("@/src/data/session", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/src/data/session")>();
  return {
    ...real,
    useSession: () => {
      const s = real.useSession();
      return { ...s, can: (a: string) => !denied.has(a) && s.can(a) };
    },
  };
});

const ALL = { pageSize: 100_000 };
const FOUNDER = "usr-sujith";
const WAREHOUSE = "usr-rajesh";

// tr-seed-5 at Bhiwandi walks as three rows, in path order (seed ledger).
const R1 = { binId: "A-01-06", skuId: "sku-flex-jogger-charcoal-s", qty: 10 };
const R2 = { binId: "A-02-01", skuId: "sku-pace-tee-bone-m", qty: 6 };
const R3 = { binId: "A-02-06", skuId: "sku-pace-tee-charcoal-m", qty: 8 };

beforeEach(() => {
  resetAll();
  localStorage.clear();
  replace.mockClear();
  denied.clear();
});

const as = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const scan = (code: string) => {
  const input = screen.getByRole("textbox", { name: /^Scan/ });
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const progress = () => screen.getByLabelText("Progress").textContent;
const alertText = () => screen.queryByRole("alert")?.textContent ?? "";
const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));
const clean = () => expect(document.body.textContent).not.toMatch(/undefined|NaN|null/);
const pieces = (sku: string, n: number) => {
  for (let i = 0; i < n; i++) scan(sku);
};
const walk = (r: { binId?: string; skuId: string; qty: number }) => {
  if (r.binId) scan(r.binId);
  pieces(r.skuId, r.qty);
};
const short = (reason: string) => {
  click("Short");
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: reason } });
  click("Mark short");
};
const counts = async () => ({
  ledger: (await ledgerRepo.list(ALL)).items.length,
  shorts: (await pickShortRepo.list(ALL)).items.length,
});

async function openBatch(userId = WAREHOUSE) {
  const b = (await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never)) as { id: string };
  as(userId, <Pick />);
  fireEvent.click(await screen.findByRole("button", { name: /TB-000001/ }));
  await screen.findByLabelText("Progress");
  return b.id;
}
async function startOnline() {
  localStorage.setItem(SESSION_KEY, WAREHOUSE);
  const start = renderHook(() => useStartPicking(), { wrapper: ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders> }).result.current;
  expect((await start(["ord-seed-02", "ord-seed-03"])).ok).toBe(true);
  return (await shipmentRepo.list(ALL)).items.filter((s) => s.status === "pick");
}
// The combined online list for ord-seed-02 + ord-seed-03: no bins, base layer navy L ×2 then hoodie ember XL ×1.
const O1 = { skuId: "sku-base-layer-navy-l", qty: 2 };
const O2 = { skuId: "sku-shift-hoodie-ember-xl", qty: 1 };
async function openOnline() {
  const ships = await startOnline();
  as(WAREHOUSE, <Pick />);
  fireEvent.click(await screen.findByRole("button", { name: "Online orders" }));
  return ships;
}

describe("/m/pick: who may pick (AC: transfer.dispatch or order.fulfil)", () => {
  it.each([
    ["store", "usr-priya"],
    ["auditor", "usr-anil"],
    ["qc", "usr-meera"],
    ["support", "usr-neha"],
  ])("%s gets the refusal and no batch or Online orders", async (_r, id) => {
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
    as(id, <Pick />);
    expect(await screen.findByText("You can't pick.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /TB-000001|Online orders/ })).toBeNull();
  });

  it.each([["warehouse", WAREHOUSE], ["founder", FOUNDER]])("%s sees open batches and Online orders", async (_r, id) => {
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
    as(id, <Pick />);
    expect(await screen.findByRole("button", { name: /TB-000001/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Online orders" })).toBeInTheDocument();
  });

  it("dispatch only: batches listed, no Online orders", async () => {
    denied.add("order.fulfil");
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
    as(WAREHOUSE, <Pick />);
    expect(await screen.findByRole("button", { name: /TB-000001/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Online orders" })).toBeNull();
  });

  it("dispatch only with no open batch says so", async () => {
    denied.add("order.fulfil");
    as(WAREHOUSE, <Pick />);
    expect(await screen.findByText("No transfer batch is open.")).toBeInTheDocument();
  });

  it("fulfil only: Online orders, no batch even when one is open", async () => {
    denied.add("transfer.dispatch");
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
    as(WAREHOUSE, <Pick />);
    expect(await screen.findByRole("button", { name: "Online orders" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /TB-000001/ })).toBeNull();
  });

  it("a picked (not open) batch is not offered", async () => {
    await transferBatchRepo.create({ number: "TB-000009", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "picked" } as never);
    as(WAREHOUSE, <Pick />);
    await screen.findByRole("button", { name: "Online orders" });
    expect(screen.queryByRole("button", { name: /TB-000009/ })).toBeNull();
  });

  it("signed out: the /m layout shows nothing and goes to /sign-in", async () => {
    const { container } = render(
      <HandheldLayout>
        <PickPage />
      </HandheldLayout>,
    );
    await settle();
    expect(container.textContent).not.toMatch(/Pick|Online orders/);
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("an inactive warehouse user sees nothing and goes to /sign-in", async () => {
    saveUsers(readUsers().map((u) => (u.id === WAREHOUSE ? ({ ...u, status: "inactive" } as typeof u) : u)));
    localStorage.setItem(SESSION_KEY, WAREHOUSE);
    const { container } = render(
      <HandheldLayout>
        <PickPage />
      </HandheldLayout>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(container.textContent).not.toMatch(/Online orders|TB-/);
  });
});

describe("/m/pick batch: scans (AC: bin first, then items)", () => {
  it("shows one row: bin, item, n of N, 0 of qty, and no undefined/NaN", async () => {
    await openBatch();
    expect(progress()).toBe("1 of 3");
    expect(screen.getByText(R1.binId)).toBeInTheDocument();
    expect(screen.getByText(/0 of 10/)).toHaveTextContent("scan the bin first");
    expect(screen.getByRole("textbox", { name: "Scan the bin" })).toBeInTheDocument();
    clean();
  });

  it("a bin in lower case with spaces is accepted", async () => {
    await openBatch();
    scan("  a-01-06  ");
    expect(alertText()).toBe("");
    expect(screen.getByRole("textbox", { name: "Scan an item" })).toBeInTheDocument();
  });

  it("an item before the bin says go to the bin and counts nothing", async () => {
    await openBatch();
    scan(R1.skuId);
    expect(alertText()).toBe(`Wrong bin — go to ${R1.binId}`);
    expect(screen.getByText(/0 of 10/)).toBeInTheDocument();
  });

  it("the next row's bin is the wrong bin", async () => {
    await openBatch();
    scan(R2.binId);
    expect(alertText()).toBe(`Wrong bin — go to ${R1.binId}`);
    expect(progress()).toBe("1 of 3");
  });

  it.each(["TR-000005-C1", "SHP-000017", R2.skuId])("after the bin, %s is the wrong item", async (code) => {
    await openBatch();
    scan(R1.binId);
    scan(code);
    expect(alertText()).toBe("Wrong item");
    expect(screen.getByText(/^0 of 10/)).toBeInTheDocument();
  });

  it("a carton code where the bin is expected is the wrong bin", async () => {
    await openBatch();
    scan("TR-000005-C1");
    expect(alertText()).toBe(`Wrong bin — go to ${R1.binId}`);
  });

  it("an item scanned by its SKU code in lower case counts", async () => {
    await openBatch();
    scan(R1.binId);
    scan("enz-ss27-flex-jogger-charcoal-s");
    expect(alertText()).toBe("");
    expect(screen.getByText(/^1 of 10/)).toBeInTheDocument();
  });

  it("a finished row advances on its own; the good scan clears a red banner", async () => {
    await openBatch();
    scan(R1.binId);
    scan("nope");
    expect(alertText()).toBe("Wrong item");
    pieces(R1.skuId, R1.qty);
    await waitFor(() => expect(progress()).toBe("2 of 3"));
    expect(alertText()).toBe("");
  });

  it("over-scan on the last row never counts past the quantity", async () => {
    await openBatch();
    walk(R1);
    walk(R2);
    walk(R3);
    expect(progress()).toBe("3 of 3");
    scan(R3.skuId);
    expect(screen.getByText(/^8 of 8/)).toBeInTheDocument();
    expect(alertText()).not.toBe("");
  });

  it("over-scan says Too many (spec wording)", async () => {
    await openBatch();
    walk(R1);
    walk(R2);
    walk(R3);
    scan(R3.skuId);
    expect(alertText()).toMatch(/Too many/);
  });
});

describe("/m/pick batch: Short, Back, Skip", () => {
  it("Short with a whitespace reason is refused and stays on the row", async () => {
    await openBatch();
    short("   ");
    expect(alertText()).toBe("Say why it is short.");
    expect(progress()).toBe("1 of 3");
  });

  it("Back is disabled at row 1 and Skip at the last row", async () => {
    await openBatch();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    click("Skip");
    click("Skip");
    expect(progress()).toBe("3 of 3");
    expect(screen.getByRole("button", { name: "Skip" })).toBeDisabled();
  });

  it("Skip then Back keeps the bin and the pieces scanned", async () => {
    await openBatch();
    scan(R1.binId);
    pieces(R1.skuId, 3);
    click("Skip");
    expect(progress()).toBe("2 of 3");
    expect(screen.getByRole("textbox", { name: "Scan the bin" })).toBeInTheDocument();
    click("Back");
    expect(screen.getByText(/^3 of 10/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Scan an item" })).toBeInTheDocument();
  });

  it("Short after partial scans records the pieces not scanned", async () => {
    const batchId = await openBatch();
    scan(R1.binId);
    pieces(R1.skuId, 4);
    short("Only four on the shelf");
    await waitFor(() => expect(progress()).toBe("2 of 3"));
    walk(R2);
    walk(R3);
    click("Finish");
    expect(await screen.findByRole("status")).toHaveTextContent("Picked 2 of 3 rows, 1 short");
    const shorts = (await pickShortRepo.list(ALL)).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ refType: "transfer-batch", refId: batchId, skuId: R1.skuId, binId: R1.binId, qty: 6, reason: "Only four on the shelf" });
    clean();
  });

  it("a short row refuses further scans", async () => {
    await openBatch();
    short("Gone");
    click("Back");
    scan(R1.binId);
    expect(alertText()).toMatch(/This row is done/);
    expect(screen.getByText(/^0 of 10.*· short$/)).toBeInTheDocument();
  });

  it("marking a fully scanned row short keeps the summary and the records in agreement", async () => {
    await openBatch();
    walk(R1);
    walk(R2);
    walk(R3);
    click("Back");
    click("Back");
    short("Changed my mind");
    click("Finish");
    const status = await screen.findByRole("status");
    const recorded = (await pickShortRepo.list(ALL)).items.length;
    const said = Number(/(\d+) short/.exec(status.textContent ?? "")?.[1] ?? 0);
    expect(said).toBe(recorded);
  });
});

describe("/m/pick batch: Finish (guarded)", () => {
  it("with a skipped row it is refused, then succeeds once the row is picked", async () => {
    await openBatch();
    walk(R1);
    click("Skip");
    walk(R3);
    const before = await counts();
    click("Finish");
    expect(await screen.findByRole("alert")).toHaveTextContent("1 row is not picked yet");
    expect(await counts()).toEqual(before);
    click("Back");
    expect(progress()).toBe("2 of 3");
    walk(R2);
    click("Finish");
    expect(await screen.findByRole("status")).toHaveTextContent("Picked 3 of 3 rows");
    expect(screen.getByRole("status").textContent).not.toMatch(/short/);
  });

  it("with nothing done names all rows (plural)", async () => {
    await openBatch();
    click("Finish");
    expect(await screen.findByRole("alert")).toHaveTextContent("3 rows are not picked yet");
  });

  it("a triple click confirms once", async () => {
    const batchId = await openBatch();
    short("Torn");
    walk(R2);
    walk(R3);
    const before = await counts();
    const finish = screen.getByRole("button", { name: "Finish" });
    fireEvent.click(finish);
    fireEvent.click(finish);
    fireEvent.click(finish);
    expect(await screen.findByRole("status")).toHaveTextContent("Picked 2 of 3 rows, 1 short");
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    const after = await counts();
    expect(after.shorts - before.shorts).toBe(1);
    expect((await transferBatchRepo.get(batchId))!.status).toBe("picked");
  });

  it("a batch confirmed elsewhere first is refused and nothing is written", async () => {
    const batchId = await openBatch();
    walk(R1);
    walk(R2);
    walk(R3);
    await transferBatchRepo.update(batchId, { status: "picked" } as never);
    const before = await counts();
    click("Finish");
    expect(await screen.findByRole("alert")).toHaveTextContent("This batch has already been picked.");
    expect(screen.queryByRole("status")).toBeNull();
    expect(await counts()).toEqual(before);
    expect((await transferRepo.get("tr-seed-5"))!.status).toBe("requested");
  });
});

describe("/m/pick batch: unfilled stock rows can only be short", () => {
  async function openShortStock() {
    const t = (await transferRepo.get("tr-seed-5"))!;
    await transferRepo.update(t.id, { lines: t.lines.map((l) => (l.skuId === R2.skuId ? { ...l, qty: 500 } : l)) } as never);
    await openBatch();
    const n = Number(progress()!.split(" of ")[1]);
    for (let i = 1; i < n; i++) click("Skip");
    return n;
  }

  it("shows No bin, refuses item scans and asks for a short", async () => {
    const n = await openShortStock();
    expect(progress()).toBe(`${n} of ${n}`);
    expect(screen.getByText("No bin")).toBeInTheDocument();
    scan(R2.skuId);
    expect(alertText()).toBe("This stock is not there — mark it short");
    expect(screen.getByText(/^0 of \d+/)).toBeInTheDocument();
    clean();
  });

  it("marked short, the whole unfilled quantity is recorded without a bin", async () => {
    const n = await openShortStock();
    const t = (await transferRepo.get("tr-seed-5"))!;
    const c = combinedPickRows([t], (await ledgerRepo.list(ALL)).items, t.fromLocationId, OWNER_ID);
    expect(c.unfilled).toHaveLength(1);
    expect(c.rows.length + 1).toBe(n);
    short("Not in stock");
    for (let i = 1; i < n; i++) click("Back");
    for (const r of c.rows) walk(r);
    click("Finish");
    expect(await screen.findByRole("status")).toHaveTextContent(`Picked ${n - 1} of ${n} rows, 1 short`);
    const shorts = (await pickShortRepo.list(ALL)).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ skuId: R2.skuId, qty: c.unfilled[0]!.qty, reason: "Not in stock" });
    expect(shorts[0]!.binId).toBeUndefined();
  });
});

describe("/m/pick online orders", () => {
  it("empty pick list: Nothing to pick here, no Finish", async () => {
    as(WAREHOUSE, <Pick />);
    fireEvent.click(await screen.findByRole("button", { name: "Online orders" }));
    expect(await screen.findByText("Nothing to pick here.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
    click("Back");
    expect(await screen.findByRole("button", { name: "Online orders" })).toBeInTheDocument();
  });

  it("rows without a bin show No bin and take items straight away", async () => {
    await openOnline();
    await screen.findByLabelText("Progress");
    expect(screen.getByText("No bin")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Scan an item" })).toBeInTheDocument();
    clean();
  });

  it("Short after partial scans records the whole row and keeps only that shipment in pick", async () => {
    const ships = await openOnline();
    await screen.findByLabelText("Progress");
    scan(O1.skuId);
    expect(screen.getByText(/^1 of 2/, { selector: "span" })).toBeInTheDocument();
    short("Torn");
    await waitFor(() => expect(progress()).toBe("2 of 2"));
    walk(O2);
    click("Finish");
    expect(await screen.findByRole("status")).toHaveTextContent("Picked 1 of 2 rows, 1 short");
    const shorts = (await pickShortRepo.list(ALL)).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ refType: "shipment", skuId: O1.skuId, qty: O1.qty, reason: "Torn" });
    const after = (await shipmentRepo.list(ALL)).items.filter((s) => ships.some((x) => x.id === s.id));
    expect(after.map((s) => s.status).sort()).toEqual(["pick", "picked"]);
  });

  it("Finish with a row left is refused and writes nothing", async () => {
    await openOnline();
    await screen.findByLabelText("Progress");
    walk(O1);
    const before = await counts();
    click("Finish");
    expect(await screen.findByRole("alert")).toHaveTextContent("1 row is not picked yet");
    expect(await counts()).toEqual(before);
    expect((await shipmentRepo.list(ALL)).items.filter((s) => s.status === "picked")).toHaveLength(0);
  });

  it("a triple click confirms once and shows no error", async () => {
    await openOnline();
    await screen.findByLabelText("Progress");
    walk(O1);
    walk(O2);
    const finish = screen.getByRole("button", { name: "Finish" });
    fireEvent.click(finish);
    fireEvent.click(finish);
    fireEvent.click(finish);
    expect(await screen.findByRole("status")).toHaveTextContent("Picked 2 of 2 rows");
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
