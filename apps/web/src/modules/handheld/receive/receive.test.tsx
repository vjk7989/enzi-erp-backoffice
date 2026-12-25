import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { onHand, transferIn } from "@enzi/domain/stock/ledger";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../../stock/ledger/data";
import { transferRepo } from "../../stock/transfers/data";
import { Receive } from "./receive";

const J = ["sku-flex-jogger-sage-m", "sku-flex-jogger-sage-l", "sku-flex-jogger-charcoal-l"]; // TR-000003: 6, 6, 10
const scan = (code: string) => {
  const input = screen.getByLabelText("Scan a carton or an item");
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

beforeEach(() => localStorage.clear());

describe("Receive: who and which transfers", () => {
  it("refuses a user who cannot receive", async () => {
    renderAs(<Receive />, "usr-aditi");
    expect(await screen.findByText("You can't receive transfers.")).toBeInTheDocument();
  });
  it("a store sees only transfers to its own store", async () => {
    renderAs(<Receive />, "usr-priya");
    expect(await screen.findByText("No transfer is on its way to you.")).toBeInTheDocument();
  });
  it("a store sees its own transfer once it goes there", async () => {
    await transferRepo.update("tr-seed-3", { toLocationId: "loc-store-bandra" });
    renderAs(<Receive />, "usr-priya");
    expect(await screen.findByRole("button", { name: /TR-000003/ })).toBeInTheDocument();
  });
  it("the warehouse and the founder see any dispatched transfer", async () => {
    renderAs(<Receive />, "usr-rajesh");
    expect(await screen.findByRole("button", { name: /TR-000003/ })).toBeInTheDocument();
  });
});

describe("Receive: scanning", () => {
  it("a carton scan adds its lines, once", async () => {
    await withCartons();
    renderAs(<Receive />);
    await open();
    scan("TR-000003-C1");
    expect(await screen.findAllByText(/6 of 6/)).toHaveLength(2);
    expect(screen.getByText(/0 of 10/)).toBeInTheDocument();
    scan("TR-000003-C1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Carton already scanned");
  });
  it("an unknown carton, and any carton when there are none, gives a red banner", async () => {
    renderAs(<Receive />);
    await open();
    scan("TR-000003-C9");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown carton");
  });
  it("an item scan adds one; a wrong item and an over-scan are refused", async () => {
    renderAs(<Receive />);
    await open();
    scan(J[0]!);
    expect(await screen.findByText(/1 of 6/)).toBeInTheDocument();
    scan("sku-pace-tee-bone-m");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong item");
    for (let i = 0; i < 5; i++) scan(J[0]!);
    await screen.findByText(/6 of 6/);
    scan(J[0]!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Already complete");
  });
  it("plus and minus count by hand and stay within the expected", async () => {
    renderAs(<Receive />);
    await open();
    const plus = (await screen.findAllByRole("button", { name: /One more/ }))[0]!;
    fireEvent.click(plus);
    fireEvent.click(plus);
    expect(await screen.findByText(/2 of 6/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /One fewer/ })[0]!);
    expect(await screen.findByText(/1 of 6/)).toBeInTheDocument();
  });
});

describe("Receive: finish", () => {
  it("receives in full when every piece is counted", async () => {
    await withCartons();
    renderAs(<Receive />);
    await open();
    scan("TR-000003-C1");
    scan("TR-000003-C2");
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Received");
    expect(screen.queryByText(/resolve on the desktop/)).not.toBeInTheDocument();
    expect((await transferRepo.get("tr-seed-3"))?.status).toBe("received");
  });
  it("received short links to the desktop transfer", async () => {
    renderAs(<Receive />);
    await open();
    scan(J[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
    expect(await screen.findByText("Received short — resolve on the desktop")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /TR-000003 on the desktop/ })).toHaveAttribute("href", "/stock/transfers/view?id=tr-seed-3");
    await waitFor(async () => expect((await transferRepo.get("tr-seed-3"))?.status).toBe("received-short"));
  });
  it("a double click on Finish receives once", async () => {
    renderAs(<Receive />);
    await open();
    const b = await screen.findByRole("button", { name: "Finish" });
    fireEvent.click(b);
    fireEvent.click(b);
    await screen.findByRole("status");
    const t = await transferRepo.get("tr-seed-3");
    expect(t?.history.filter((h) => /received/.test(h.text))).toHaveLength(1);
  });
});

describe("Receive: a store return", () => {
  it("lands the pieces waiting for inspection, not ready", async () => {
    await transferRepo.update("tr-seed-3", { fromLocationId: "loc-store-jubilee", toLocationId: "loc-bhiwandi" });
    await ledgerRepo.append(J.map((skuId, i) => transferIn({ skuId, locationId: "loc-bhiwandi", ownerId: "co-in", qty: [6, 6, 10][i]!, at: "2026-12-14T10:00:00.000Z", by: "t", refType: "transfer", refId: "tr-seed-3" })));
    const at = async (state: "ready" | "awaiting-inspection") => onHand((await ledgerRepo.list({ pageSize: 100_000 })).items, { skuId: J[2]!, locationId: "loc-bhiwandi", state });
    const ready = await at("ready");
    const waiting = await at("awaiting-inspection");
    renderAs(<Receive />, "usr-rajesh");
    await open();
    for (let i = 0; i < 3; i++) for (let n = 0; n < [6, 6, 10][i]!; n++) scan(J[i]!);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByText("Received")).toBeInTheDocument();
    expect(await at("awaiting-inspection")).toBe(waiting + 10);
    expect(await at("ready")).toBe(ready);
  });
});
