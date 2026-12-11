// S4.3.1 edges: /m/receive (ADR-035 #1 gated by action, #5 keyboard-wedge scan codes).
import { skusOf } from "@enzi/domain/product/style";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import HandheldLayout from "@/app/(handheld)/m/layout";
import ReceivePage from "@/app/(handheld)/m/receive/page";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers, saveUsers } from "@/src/data/users";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";

import { ledgerRepo } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";
import { transferRepo } from "../../stock/transfers/data";
import { Receive } from "./receive";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/m/receive" }));

const J = ["sku-flex-jogger-sage-m", "sku-flex-jogger-sage-l", "sku-flex-jogger-charcoal-l"]; // TR-000003: 6, 6, 10
const LABEL = "Scan a carton or an item";
const scan = (code: string) => {
  const input = screen.getByLabelText(LABEL);
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const open = async (number = "TR-000003") => fireEvent.click(await screen.findByRole("button", { name: new RegExp(number) }));
const withCartons = () =>
  transferRepo.update("tr-seed-3", {
    cartons: [
      { code: "TR-000003-C1", lines: [{ skuId: J[0]!, qty: 6 }, { skuId: J[1]!, qty: 6 }] },
      { code: "TR-000003-C2", lines: [{ skuId: J[2]!, qty: 10 }] },
    ],
  });
const codeOf = async (skuId: string) => {
  const styles = (await styleRepo.list({ pageSize: 10_000 })).items;
  return styles.flatMap(skusOf).find((s) => s.id === skuId)!.code;
};
const ledgerSize = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items.length;
const alert = () => screen.queryByRole("alert");
const noBadText = () => expect(document.body.textContent).not.toMatch(/undefined|NaN|null/);

beforeEach(() => {
  localStorage.clear();
  replace.mockClear();
});

describe("/m/receive: who may open it", () => {
  it.each([
    ["auditor", "usr-anil"],
    ["qc", "usr-meera"],
    ["sourcing", "usr-aditi"],
    ["designer", "usr-kabir"],
    ["finance", "usr-farah"],
    ["support", "usr-neha"],
  ])("%s sees the refusal and no transfer", async (_, id) => {
    renderAs(<Receive />, id);
    expect(await screen.findByText("You can't receive transfers.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /TR-000003/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument();
  });

  it("signed out: the route renders nothing and goes to /sign-in", () => {
    const { container } = render(
      <HandheldLayout>
        <ReceivePage />
      </HandheldLayout>,
    );
    expect(container.textContent).toBe("");
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("an inactive warehouse user is treated as signed out (no fallback to another account)", () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-rajesh" ? ({ ...u, status: "inactive" } as typeof u) : u)));
    localStorage.setItem(SESSION_KEY, "usr-rajesh");
    const { container } = render(
      <HandheldLayout>
        <ReceivePage />
      </HandheldLayout>,
    );
    expect(container.textContent).not.toMatch(/TR-000003|Receive a transfer/);
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("a signed-in warehouse user reaches the list through the real layout and page", async () => {
    localStorage.setItem(SESSION_KEY, "usr-rajesh");
    render(
      <HandheldLayout>
        <ReceivePage />
      </HandheldLayout>,
    );
    expect(await screen.findByRole("button", { name: /TR-000003/ })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("/m/receive: the list", () => {
  it("shows only dispatched transfers (not closed, received-short or requested ones)", async () => {
    await transferRepo.update("tr-seed-3", { toLocationId: "loc-store-bandra" });
    renderAs(<Receive />, "usr-rajesh");
    await screen.findByRole("button", { name: /TR-000003/ });
    for (const n of ["TR-000001", "TR-000002", "TR-000004"]) expect(screen.queryByRole("button", { name: new RegExp(n) })).not.toBeInTheDocument();
  });

  it("a row shows the source and the picked total, with no undefined/NaN", async () => {
    renderAs(<Receive />, "usr-rajesh");
    const b = await screen.findByRole("button", { name: /TR-000003/ });
    expect(b).toHaveTextContent(/22 pieces/);
    noBadText();
  });

  it("an unknown source place falls back to its id, still no undefined", async () => {
    await transferRepo.update("tr-seed-3", { fromLocationId: "loc-gone" });
    renderAs(<Receive />, "usr-rajesh");
    expect(await screen.findByRole("button", { name: /from loc-gone/ })).toBeInTheDocument();
    noBadText();
  });

  it("a store user cannot see another store's transfer (no id route exists to open it)", async () => {
    renderAs(<Receive />, "usr-priya"); // TR-000003 goes to Jubilee, Priya is Bandra
    expect(await screen.findByText("No transfer is on its way to you.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /TR-000003/ })).not.toBeInTheDocument();
  });

  it("a store user whose opened transfer is re-routed to another store is refused at Finish, nothing written", async () => {
    await transferRepo.update("tr-seed-3", { toLocationId: "loc-store-bandra" });
    renderAs(<Receive />, "usr-priya");
    await open();
    await transferRepo.update("tr-seed-3", { toLocationId: "loc-store-jubilee" });
    const before = await ledgerSize();
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A store receives only at its own place.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect((await transferRepo.get("tr-seed-3"))?.status).toBe("dispatched");
    expect(await ledgerSize()).toBe(before);
  });
});

describe("/m/receive: scan input shapes", () => {
  it("a SKU code with spaces, lower case and a CRLF tail counts one", async () => {
    const code = await codeOf(J[0]!);
    renderAs(<Receive />);
    await open();
    scan(`  ${code.toLowerCase()}\r\n`);
    expect(await screen.findByText(/1 of 6/)).toBeInTheDocument();
    expect(alert()).not.toBeInTheDocument();
  });

  it("a SKU code and a SKU id both count against the same row", async () => {
    const code = await codeOf(J[0]!);
    renderAs(<Receive />);
    await open();
    scan(code);
    scan(J[0]!.toUpperCase());
    expect(await screen.findByText(/2 of 6/)).toBeInTheDocument();
  });

  it("a carton code in lower case with spaces is accepted, and its repeat in upper case is caught", async () => {
    await withCartons();
    renderAs(<Receive />);
    await open();
    scan("  tr-000003-c2 ");
    expect(await screen.findByText(/10 of 10/)).toBeInTheDocument();
    scan("TR-000003-C2");
    expect(await screen.findByRole("alert")).toHaveTextContent("Carton already scanned");
    expect(screen.getByText(/10 of 10/)).toBeInTheDocument();
  });

  it("a carton of another transfer is an unknown carton, counts unchanged", async () => {
    await withCartons();
    renderAs(<Receive />);
    await open();
    scan("TR-000001-C1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown carton");
    expect(screen.getAllByText(/^0 of/)).toHaveLength(3);
  });

  it("a carton scan on a transfer without cartons is an unknown carton", async () => {
    renderAs(<Receive />);
    await open();
    scan("TR-000003-C1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown carton");
    expect(screen.getAllByText(/^0 of/)).toHaveLength(3);
  });

  it("a carton that would push an item above its expected says Count again and changes nothing", async () => {
    await withCartons();
    renderAs(<Receive />);
    await open();
    scan(J[0]!); // 1 of 6 sage-m by piece
    await screen.findByText(/1 of 6/);
    scan("TR-000003-C1"); // would make 7 of 6
    expect(await screen.findByRole("alert")).toHaveTextContent("Count again");
    expect(screen.getByText(/1 of 6/)).toBeInTheDocument();
    expect(screen.getByText(/^0 of 6/)).toBeInTheDocument();
    // the refused carton is not marked done: after taking the piece back it goes in
    fireEvent.click(screen.getAllByRole("button", { name: /One fewer/ })[0]!);
    scan("TR-000003-C1");
    expect(await screen.findAllByText(/6 of 6/)).toHaveLength(2);
  });

  it("a shipment number scanned here is refused as a wrong item (recorded behaviour)", async () => {
    renderAs(<Receive />);
    await open();
    scan("SHP-000001");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong item");
  });

  it("a blank or whitespace-only scan does nothing", async () => {
    renderAs(<Receive />);
    await open();
    scan("   ");
    scan("\r\n");
    expect(alert()).not.toBeInTheDocument();
    expect(screen.getAllByText(/^0 of/)).toHaveLength(3);
  });

  it("rapid scans without waiting all count, then the next is Already complete", async () => {
    renderAs(<Receive />);
    await open();
    await screen.findByLabelText(LABEL);
    for (let i = 0; i < 7; i++) scan(J[0]!);
    expect(await screen.findByText(/6 of 6/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Already complete");
  });

  it("a good scan clears the previous red banner", async () => {
    renderAs(<Receive />);
    await open();
    scan("nope");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong item");
    scan(J[1]!);
    await screen.findByText(/1 of 6/);
    expect(alert()).not.toBeInTheDocument();
  });
});

describe("/m/receive: manual +/- and the running list", () => {
  it("- at 0 stays at 0; + at the expected stays at the expected", async () => {
    renderAs(<Receive />);
    await open();
    const minus = (await screen.findAllByRole("button", { name: /One fewer/ }))[0]!;
    fireEvent.click(minus);
    expect(screen.queryByText(/-1 of/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/^0 of 6/).length).toBeGreaterThan(0);
    const plus = screen.getAllByRole("button", { name: /One more/ })[0]!;
    for (let i = 0; i < 8; i++) fireEvent.click(plus);
    expect(await screen.findByText(/6 of 6/)).toBeInTheDocument();
    expect(screen.queryByText(/7 of 6|8 of 6/)).not.toBeInTheDocument();
  });

  it("shows n missing and a red border only on rows that differ", async () => {
    renderAs(<Receive />);
    await open();
    const plus = (await screen.findAllByRole("button", { name: /One more/ }))[1]!;
    for (let i = 0; i < 6; i++) fireEvent.click(plus);
    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("6 missing");
    expect(items[0]!.className).toMatch(/border-destructive/);
    expect(items[1]).not.toHaveTextContent(/missing/);
    expect(items[1]!.className).not.toMatch(/border-destructive/);
    expect(items[2]).toHaveTextContent("10 missing");
    noBadText();
  });
});

describe("/m/receive: finish", () => {
  it("with nothing scanned receives all short, writes no stock in, and links to the desktop", async () => {
    renderAs(<Receive />);
    await open();
    const before = await ledgerSize();
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Received short — resolve on the desktop");
    expect(screen.getByRole("link", { name: /on the desktop/ })).toHaveAttribute("href", "/stock/transfers/view?id=tr-seed-3");
    const t = await transferRepo.get("tr-seed-3");
    expect(t?.status).toBe("received-short");
    expect(t?.lines.map((l) => l.receivedQty)).toEqual([0, 0, 0]);
    expect(await ledgerSize()).toBe(before);
    noBadText();
  });

  it("an exact count by hand receives in full, with receivedQty equal to picked", async () => {
    renderAs(<Receive />);
    await open();
    const plus = await screen.findAllByRole("button", { name: /One more/ });
    [6, 6, 10].forEach((n, i) => {
      for (let k = 0; k < n; k++) fireEvent.click(plus[i]!);
    });
    expect(screen.queryByText(/missing/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/^Received$/);
    expect(screen.queryByRole("link", { name: /on the desktop/ })).not.toBeInTheDocument();
    const t = await transferRepo.get("tr-seed-3");
    expect(t?.status).toBe("received");
    expect(t?.lines.map((l) => l.receivedQty)).toEqual([6, 6, 10]);
  });

  it("a triple click on Finish receives once: one history entry, one set of movements", async () => {
    renderAs(<Receive />);
    await open();
    scan(J[0]!);
    await screen.findByText(/1 of 6/);
    const before = await ledgerSize();
    const b = screen.getByRole("button", { name: "Finish" });
    fireEvent.click(b);
    fireEvent.click(b);
    fireEvent.click(b);
    await screen.findByRole("status");
    const t = await transferRepo.get("tr-seed-3");
    expect(t?.history.filter((h) => /received/.test(h.text))).toHaveLength(1);
    const added = (await ledgerSize()) - before;
    expect(added).toBeGreaterThan(0);
    // a second write would double the stock-in movements
    const mine = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items.filter((mv) => mv.refId === "tr-seed-3" && mv.at === t?.receivedAt);
    expect(mine.length).toBe(added);
  });

  it("finish after another device already received it is refused and nothing is written", async () => {
    renderAs(<Receive />);
    await open();
    scan(J[0]!);
    await screen.findByText(/1 of 6/);
    await transferRepo.update("tr-seed-3", { status: "received" });
    const before = await ledgerSize();
    const historyBefore = (await transferRepo.get("tr-seed-3"))!.history.length;
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only a dispatched transfer can be received.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(await ledgerSize()).toBe(before);
    expect((await transferRepo.get("tr-seed-3"))!.history.length).toBe(historyBefore);
    // the count is kept on screen
    expect(screen.getByText(/1 of 6/)).toBeInTheDocument();
  });

  it("the result stays after the transfer leaves the list; Back shows the list without it", async () => {
    renderAs(<Receive />, "usr-rajesh");
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
    await screen.findByRole("status");
    await act(() => new Promise((r) => setTimeout(r, 50))); // let the list refetch
    expect(screen.getByRole("status")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to the list" }));
    expect(await screen.findByText("No transfer is on its way to you.")).toBeInTheDocument();
  });

  it("scans after the result are ignored (no scan field is shown)", async () => {
    renderAs(<Receive />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
    await screen.findByRole("status");
    expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument();
  });

  it("Back before finishing writes nothing and the transfer stays dispatched", async () => {
    renderAs(<Receive />);
    await open();
    scan(J[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(await screen.findByRole("button", { name: /TR-000003/ })).toBeInTheDocument();
    await waitFor(async () => expect((await transferRepo.get("tr-seed-3"))?.status).toBe("dispatched"));
  });
});
