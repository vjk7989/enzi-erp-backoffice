import { act, renderHook } from "@testing-library/react";
import * as poDomain from "@enzi/domain/procurement/purchase-order";
import * as reqDomain from "@enzi/domain/procurement/requisition";
import * as sampleDomain from "@enzi/domain/procurement/sample";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import * as poScreenDomain from "@/src/modules/buying/purchase-orders/domain";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import * as recordScreenDomain from "@/src/modules/buying/requisitions/domain";
import { requisitionRepo } from "@/src/modules/buying/requisitions/data";
import { sampleRepo } from "@/src/modules/buying/samples/data";

import type { Attention, AttentionAction } from "./engine";
import { useRunAction } from "./run-action";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
vi.mock("@enzi/domain/procurement/requisition", async (orig) => {
  const m = await orig<typeof import("@enzi/domain/procurement/requisition")>();
  return { ...m, transitionRequisition: vi.fn(m.transitionRequisition) };
});
vi.mock("@enzi/domain/procurement/sample", async (orig) => {
  const m = await orig<typeof import("@enzi/domain/procurement/sample")>();
  return { ...m, approveSample: vi.fn(m.approveSample) };
});
vi.mock("@enzi/domain/procurement/purchase-order", async (orig) => {
  const m = await orig<typeof import("@enzi/domain/procurement/purchase-order")>();
  return { ...m, applyTransition: vi.fn(m.applyTransition), addHistory: vi.fn(m.addHistory) };
});

const item = (recordId: string) => ({ recordId }) as Attention;
const action = (run: AttentionAction["run"], extra: Partial<AttentionAction> = {}): AttentionAction => ({ label: "x", variant: "primary", run, ...extra });

const hookAs = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => useRunAction(), { wrapper: AppProviders }).result;
};

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  vi.clearAllMocks();
});

describe("useRunAction calls the same domain rules as the record screens", () => {
  it("the record screens import the very same rule functions", () => {
    expect(recordScreenDomain.transitionRequisition).toBe(reqDomain.transitionRequisition);
    expect(recordScreenDomain.approveSample).toBe(sampleDomain.approveSample);
    expect(poScreenDomain.applyTransition).toBe(poDomain.applyTransition);
    expect(poScreenDomain.addHistory).toBe(poDomain.addHistory);
  });

  it("approve-requisition goes through transitionRequisition to 'approved'", async () => {
    const run = hookAs("usr-aditi");
    let out: string | null = null;
    await act(async () => void (out = await run.current(item("req-002"), action("approve-requisition"))));
    expect(reqDomain.transitionRequisition).toHaveBeenCalledWith(expect.objectContaining({ id: "req-002" }), "approved", expect.objectContaining({ user: expect.objectContaining({ id: "usr-aditi" }) }));
    expect(out).toBe("REQ-000002 is approved.");
    expect((await requisitionRepo.get("req-002"))!.status).toBe("approved");
  });

  it("approve-sample goes through approveSample for the slot it waits on", async () => {
    const run = hookAs("usr-kabir");
    await act(async () => void (await run.current(item("smp-002"), action("approve-sample"))));
    expect(sampleDomain.approveSample).toHaveBeenCalledWith(expect.objectContaining({ id: "smp-002" }), "designer", expect.anything());
    expect((await sampleRepo.get("smp-002"))!.status).toBe("designer-approved");
  });

  it("accept-short goes through applyTransition to 'closed'", async () => {
    const run = hookAs("usr-aditi");
    await act(async () => void (await run.current(item("po-in-000212"), action("accept-short", { history: "Accepted the short delivery" }))));
    expect(poDomain.applyTransition).toHaveBeenCalledWith(expect.objectContaining({ id: "po-in-000212" }), "closed", expect.anything(), expect.any(String), "Accepted the short delivery");
    expect((await poRepo.get("po-in-000212"))!.status).toBe("closed");
  });

  it("credit-note goes through addHistory and leaves the status alone", async () => {
    const run = hookAs("usr-aditi");
    await act(async () => void (await run.current(item("po-in-000212"), action("credit-note", { history: "Asked for it" }))));
    expect(poDomain.addHistory).toHaveBeenCalled();
    const po = (await poRepo.get("po-in-000212"))!;
    expect(po.status).toBe("partly-received");
    expect(po.history[0].text).toBe("Asked for it");
  });
});

describe("a refused action toasts its reason and is not done", () => {
  it("approving a requisition that is no longer submitted", async () => {
    const run = hookAs("usr-aditi");
    let out: string | null = "x";
    await act(async () => void (out = await run.current(item("req-003"), action("approve-requisition"))));
    expect(out).toBeNull();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0][0]).toMatch(/cannot become approved/);
  });

  it("approving a sample as the wrong role", async () => {
    const run = hookAs("usr-aditi");
    let out: string | null = "x";
    await act(async () => void (out = await run.current(item("smp-002"), action("approve-sample"))));
    expect(out).toBeNull();
    expect(toast).toHaveBeenCalledWith("Only the designer can act on the designer step.");
    expect((await sampleRepo.get("smp-002"))!.status).toBe("received");
  });

  it("approving a sample that is not waiting any more", async () => {
    const run = hookAs("usr-sujith");
    let out: string | null = "x";
    await act(async () => void (out = await run.current(item("smp-004"), action("approve-sample"))));
    expect(out).toBeNull();
    expect(toast).toHaveBeenCalledWith("That sample is not waiting for an approval any more.");
  });

  it("accepting a short delivery on an order that is already closed", async () => {
    const run = hookAs("usr-aditi");
    let out: string | null = "x";
    await act(async () => void (out = await run.current(item("po-in-000201"), action("accept-short"))));
    expect(out).toBeNull();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0][0]).toMatch(/Cannot move PO-IN-000201/);
  });

  it("accepting a short delivery without the right to move orders", async () => {
    const run = hookAs("usr-meera");
    let out: string | null = "x";
    await act(async () => void (out = await run.current(item("po-in-000212"), action("accept-short"))));
    expect(out).toBeNull();
    expect((await poRepo.get("po-in-000212"))!.status).toBe("partly-received");
  });

  it("a record that is gone", async () => {
    const run = hookAs("usr-aditi");
    for (const [id, a, why] of [
      ["no-such-po", "credit-note", "That purchase order is no longer there."],
      ["no-such-req", "approve-requisition", "That requisition is no longer there."],
      ["no-such-sample", "approve-sample", "That sample is not waiting for an approval any more."],
    ] as const) {
      let out: string | null = "x";
      await act(async () => void (out = await run.current(item(id), action(a))));
      expect(out).toBeNull();
      expect(toast).toHaveBeenLastCalledWith(why);
    }
  });

  it("an action with no run (a link) does nothing and toasts nothing", async () => {
    const run = hookAs("usr-aditi");
    let out: string | null = "x";
    await act(async () => void (out = await run.current(item("po-in-000212"), { label: "Open", variant: "outline", href: "/x" })));
    expect(out).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("running twice at once", () => {
  it("two concurrent approvals of the same requisition succeed only once", async () => {
    const run = hookAs("usr-aditi");
    let results: (string | null)[] = [];
    await act(async () => {
      results = await Promise.all([run.current(item("req-002"), action("approve-requisition")), run.current(item("req-002"), action("approve-requisition"))]);
    });
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });
});
