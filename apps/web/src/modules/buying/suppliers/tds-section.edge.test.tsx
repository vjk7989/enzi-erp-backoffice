// E20.3 edges: the TDS section on the supplier form and detail (from the diff and the AC only).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { tdsFor } from "@enzi/domain/finance/tds";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/suppliers.json";
import { supplierRepo } from "./data";
import { SupplierDetail } from "./supplier-detail";
import { SupplierForm } from "./supplier-form";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

const KEY = "enzi:v2:suppliers";
const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is saved/)));
  toast.mockClear();
};
const edit = async (id: string) => {
  const view = ui(<SupplierForm id={id} />);
  await screen.findByLabelText("Country");
  return view;
};
const detail = async (id: string, text: string) => {
  const view = ui(<SupplierDetail id={id} />);
  expect(await screen.findByText(text)).toBeInTheDocument();
  return view;
};
/** The raw stored row, so a key set to "" or left behind shows up. */
const stored = (id: string) => (JSON.parse(localStorage.getItem(KEY) ?? "[]") as Record<string, unknown>[]).find((r) => r.id === id);

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

beforeEach(() => {
  resetAll();
  toast.mockClear();
  push.mockClear();
});

describe("every section saves and shows its label and rate (company PAN)", () => {
  // sup-metro's PAN AAAFM9012E has F as its 4th letter: a firm, so the section rate.
  it.each([
    ["194C Job work and contracts", "194C", "2"],
    ["194J Technical services", "194J-technical", "2"],
    ["194J Professional fees", "194J-professional", "10"],
    ["194Q Purchase of goods", "194Q", "0.1"],
  ])("%s", async (label, code, rate) => {
    const view = await edit("sup-metro");
    await pick("TDS section", label);
    await save();
    view.unmount();
    expect(stored("sup-metro")?.tdsSection).toBe(code);
    await detail("sup-metro", `${label} · ${rate} %`);
  });
});

describe("rates the detail shows", () => {
  it.each([
    ["194J Professional fees", "20"],
    ["194J Technical services", "20"],
  ])("%s with no PAN shows the no-PAN rate", async (label, rate) => {
    const view = await edit("sup-metro");
    await pick("TDS section", label);
    fill("PAN", "");
    await save();
    view.unmount();
    await detail("sup-metro", `${label} · ${rate} %`);
  });

  it("194C with an HUF PAN (4th letter H) shows the individual 1 %", async () => {
    const view = await edit("sup-kavya");
    fill("PAN", "AAAHK5678D");
    await save();
    view.unmount();
    await detail("sup-kavya", "194C Job work and contracts · 1 %");
  });

  it("194Q has no individual rate: a person's PAN still shows 0.1 %", async () => {
    // Seeded sup-shree is 194Q with PAN AAAPS1234C (4th letter P).
    await detail("sup-shree", "194Q Purchase of goods · 0.1 %");
  });

  it("194Q with no PAN shows 5 %", async () => {
    const view = await edit("sup-packcraft");
    fill("PAN", "");
    await save();
    view.unmount();
    await detail("sup-packcraft", "194Q Purchase of goods · 5 %");
  });
});

describe("clearing the section", () => {
  it("None deletes the key instead of storing an empty string", async () => {
    const view = await edit("sup-threadline");
    await pick("TDS section", "None");
    await save();
    view.unmount();
    const row = stored("sup-threadline");
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty("tdsSection");
    await detail("sup-threadline", "Not set");
  });

  it("India to Italy clears it on save, and back to India it stays cleared", async () => {
    let view = await edit("sup-kavya");
    fill("Country", "Italy");
    expect(screen.queryByLabelText("TDS section")).not.toBeInTheDocument();
    await save();
    view.unmount();
    expect(stored("sup-kavya")).not.toHaveProperty("tdsSection");
    view = ui(<SupplierDetail id="sup-kavya" />);
    await screen.findAllByText(seed.find((r) => r.id === "sup-kavya")!.name);
    expect(screen.queryByText("TDS section")).not.toBeInTheDocument();
    view.unmount();

    view = await edit("sup-kavya");
    fill("Country", "India");
    expect(screen.getByLabelText("TDS section")).toHaveTextContent("None");
    await save();
    view.unmount();
    expect(stored("sup-kavya")).not.toHaveProperty("tdsSection");
    await detail("sup-kavya", "Not set");
  });

  it("a non-Indian supplier's detail has no TDS section row", async () => {
    ui(<SupplierDetail id="sup-valbiella" />);
    await screen.findAllByText(seed.find((s) => s.id === "sup-valbiella")!.name);
    expect(screen.queryByText("TDS section")).not.toBeInTheDocument();
  });
});

describe("old data and refused saves", () => {
  it("an old v2 record without the key loads: detail says Not set, form starts at None", async () => {
    const at = "2026-01-01T00:00:00.000Z";
    const rows = seed.map((s) => {
      const { tdsSection: _t, ...old } = s as typeof s & { tdsSection?: string };
      return { ...old, createdAt: at, updatedAt: at };
    });
    localStorage.setItem(KEY, JSON.stringify(rows));
    const view = await detail("sup-kavya", "Not set");
    view.unmount();
    await edit("sup-kavya");
    expect(screen.getByLabelText("TDS section")).toHaveTextContent("None");
  });

  it("a refused save (blank name) writes no tdsSection", async () => {
    const before = localStorage.getItem(KEY);
    await edit("sup-kavya");
    await pick("TDS section", "194J Professional fees");
    fill("Supplier name", "");
    fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(screen.getByLabelText("Supplier name")).toHaveAttribute("aria-invalid", "true"));
    expect(toast).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBe(before);
    expect((await supplierRepo.get("sup-kavya"))?.tdsSection).toBe("194C");
  });
});

describe("the detail agrees with tdsFor", () => {
  it("a supplier saved with country 'india' (lower case): the detail rate is the rate tdsFor deducts", async () => {
    const view = await edit("sup-kavya");
    fill("Country", "india");
    await save();
    view.unmount();
    await detail("sup-kavya", "194C Job work and contracts · 2 %");
    const supplier = (await supplierRepo.get("sup-kavya"))!;
    const tds = tdsFor({ supplier, companyId: "co-in", doc: { id: "b1", date: "2026-12-01", base: 200_000 }, earlier: [], today: "2026-12-01" });
    expect(tds?.pct).toBe(2);
  });
});
