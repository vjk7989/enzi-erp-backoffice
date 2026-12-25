import { setPolicySource, type PolicyKey } from "@enzi/domain/policy";
import { act, render, screen } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { ContractsList } from "../buying/contracts/contracts-list";
import { buildAttention, type AttentionData, type Person } from "./engine";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const founder: Person = { id: "usr-f", role: "founder", name: "F", status: "active" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

it("a contracts screen that is open follows a changed warning period, without a reload", async () => {
  render(<ContractsList />, { wrapper: AppProviders });
  expect(await screen.findByText(/2 contracts end within 60 days/)).toBeInTheDocument();
  await act(async () => void (await savePolicy("buying.contractExpiringDays", 1, { role: "founder" } as never)));
  expect(await screen.findByText("No contract ends in the next 1 day.")).toBeInTheDocument();
});

// Last: it replaces the stored source of the limits for the rest of this file.
it("attention deadlines, severity and the ship-within sentence follow the policies", () => {
  const data = {
    pos: [],
    rfqs: [],
    samples: [],
    requisitions: [],
    contractItems: [],
    users: [founder],
    supplierName: () => "Sup",
    orders: [{ id: "o1", number: "ENZ-1", lines: [{ reservedQty: 1 }], payment: { paidAt: "2026-12-01", amount: 100 } }],
    counts: [{ id: "c1", number: "CNT-1", status: "submitted", submittedAt: "2026-12-01", locationId: "wh", lines: [{ expected: 2, counted: 1 }] }],
    receipts: [{ id: "r1", number: "GRN-1", status: "posted", receivedOn: "2026-12-01", lines: [{ damagedQty: 1 }] }],
    payables: [{ id: "i1", number: "INV-1", supplierId: "s1", poId: "p1", dueDate: "2026-12-01", status: "approved", currency: "INR", totalMinor: 100 }],
  } as unknown as AttentionData;
  const items = (values: Partial<Record<PolicyKey, number>>) => {
    setPolicySource(() => values);
    const all = buildAttention(data, founder, "2026-12-10");
    return (kind: string) => all.find((i) => i.kind === kind);
  };
  const before = items({});
  expect(before("shipment-late")).toMatchObject({ dueAt: "2026-12-03", body: "Reserved pieces should leave within 2 days of payment. Pick, pack and ship them." });
  expect(before("count-difference")?.dueAt).toBe("2026-12-03");
  expect(before("receipt-claim")?.dueAt).toBe("2026-12-04");
  expect(before("payment-overdue")?.severity).toBe("warning");
  const after = items({ "selling.shipWithinDays": 5, "stock.countDecideDays": 4, "buying.claimWithinDays": 7, "money.overdueCriticalDays": 5 });
  expect(after("shipment-late")).toMatchObject({ dueAt: "2026-12-06", body: "Reserved pieces should leave within 5 days of payment. Pick, pack and ship them." });
  expect(after("count-difference")?.dueAt).toBe("2026-12-05");
  expect(after("receipt-claim")?.dueAt).toBe("2026-12-08");
  expect(after("payment-overdue")?.severity).toBe("critical");
});
