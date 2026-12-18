import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { toast } from "@enzi/ui";

import { materialRepo } from "../../buying/materials/data";
import { departmentRepo } from "../product-setup/data";
import { styleRepo } from "../styles/data";
import { hsnRepo } from "./data";
import { TaxPage } from "./tax-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  // "Today" is fixed at 18 Dec 2026 (the R4 worked example), so tomorrow is 19 Dec 2026.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 18, 10, 0, 0));
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
afterEach(() => vi.useRealTimers());

const EARLIEST = "A new rate starts tomorrow at the earliest (19 Dec 2026). Invoices already issued keep their rate.";
const ORDER = "The rate up to the limit must be lower than the rate above it.";
const SEED_ENTRY = { from: "2017-07-01", rule: { kind: "band", low: 5, high: 18, upTo: 2500 } };

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<TaxPage />, { wrapper: AppProviders });
};
const fill = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const pick = async (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const tick = async (...codes: string[]) => {
  for (const c of codes) fireEvent.click(await screen.findByRole("checkbox", { name: `Select ${c}` }));
};
const apply = () => fireEvent.click(screen.getByRole("button", { name: "Apply" }));
const history = async (code: string) => (await hsnRepo.list({ pageSize: 100 })).items.find((c) => c.code === code)!.rates;
const table = () => screen.getByRole("table", { name: "HSN codes", hidden: true });
/** The page row whose mono HSN cell is exactly `code`. */
const rowOf = async (code: string) => {
  fireEvent.change(await screen.findByLabelText("Search the table"), { target: { value: code } });
  const cell = await within(table()).findByText(code, { selector: "span.font-mono" });
  return cell.closest("tr")!;
};
const openRate = async (...codes: string[]) => {
  as("usr-farah");
  await tick(...codes);
  fireEvent.click(screen.getByRole("button", { name: `Change rate for ${codes.length} ${codes.length === 1 ? "code" : "codes"}` }));
  return screen.findByRole("dialog");
};

describe("Bulk rate change edges (E2.5, R4, R10, ADR-131)", () => {
  // AC2 / R10: singular toast and singular title for one code
  it("one code gives the singular title and toast", async () => {
    const dialog = await openRate("6109");
    expect(within(dialog).getByText("Change the GST rate of HSN 6109")).toBeInTheDocument();
    fill("Starts on", "2027-04-01");
    await pick("GST rate", "5%");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6109 changes to 5% from 1 Apr 2027."));
    expect(toast).toHaveBeenCalledTimes(1);
  });

  // AC2 / R10: plural toast; both rows show the next change
  it("two codes give the plural toast and both rows show the next change", async () => {
    const dialog = await openRate("6110", "6103");
    expect(within(dialog).getByText("Change the GST rate of 2 HSN codes")).toBeInTheDocument();
    fill("Starts on", "2027-04-01");
    await pick("GST rate", "40%");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 HSN codes change to 40% from 1 Apr 2027."));
    expect(within(await rowOf("6110")).getByText("40% from 1 Apr 2027")).toBeInTheDocument();
    expect(within(await rowOf("6103")).getByText("40% from 1 Apr 2027")).toBeInTheDocument();
  });

  // §4.2 default + R4 boundary: tomorrow is the earliest date and is accepted
  it("defaults Starts on to tomorrow, which is accepted", async () => {
    await openRate("6109");
    expect(screen.getByLabelText("Starts on")).toHaveValue("2026-12-19");
    await pick("GST rate", "5%");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6109 changes to 5% from 19 Dec 2026."));
    expect((await history("6109")).map((e) => e.from)).toEqual(["2017-07-01", "2026-12-19"]);
  });

  // R2 rateText for a band in the preview and in Next change
  it("a band rule shows its rateText in the preview, the toast and Next change", async () => {
    await openRate("6109");
    fill("Starts on", "2027-04-01");
    await pick("Rate", "Lower rate up to a price");
    await pick("Rate above the limit", "40%");
    fill("Price limit per piece, before tax, in rupees", "3000");
    const text = "5% up to ₹3,000 a piece, else 40%";
    const preview = screen.getByRole("table", { name: "Rate change preview" });
    expect(within(preview).getByText(text)).toBeInTheDocument();
    expect(within(preview).getByText("5% up to ₹2,500 a piece, else 18%")).toBeInTheDocument();
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(`HSN 6109 changes to ${text} from 1 Apr 2027.`));
    expect(within(await rowOf("6109")).getByText(`${text} from 1 Apr 2027`)).toBeInTheDocument();
  });

  // R4 / ADR-131: today, yesterday and a long-past date typed in are refused; nothing is written to any ticked code
  it.each([
    ["today", "2026-12-18"],
    ["yesterday", "2026-12-17"],
    ["a past date typed in", "2020-01-01"],
  ])("refuses %s and writes nothing to any ticked code", async (_, from) => {
    await openRate("6109", "6110", "6103");
    fill("Starts on", from);
    await pick("GST rate", "5%");
    apply();
    expect(await screen.findByText(EARLIEST)).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    for (const c of ["6109", "6110", "6103"]) expect(await history(c)).toEqual([SEED_ENTRY]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  // R4: a blank date
  it("refuses a blank start date with the R4 sentence", async () => {
    await openRate("6109");
    fill("Starts on", "");
    apply();
    expect(await screen.findByText("Choose the date the new rate starts.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(await history("6109")).toEqual([SEED_ENTRY]);
  });

  // R2 refusal in the dialog: low >= high writes nothing to any of the ticked codes
  it("a refused band rule writes nothing to any ticked code", async () => {
    await openRate("6109", "6110");
    fill("Starts on", "2027-04-01");
    await pick("Rate", "Lower rate up to a price");
    await pick("Rate up to the limit", "18%");
    await pick("Rate above the limit", "5%");
    fill("Price limit per piece, before tax, in rupees", "2500");
    apply();
    expect(await screen.findByText(ORDER)).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(await history("6109")).toEqual([SEED_ENTRY]);
    expect(await history("6110")).toEqual([SEED_ENTRY]);
  });

  // R4 / AC3: same future date replaces (still 2 entries), the entry in force is untouched
  it("a same-date change replaces the future entry and keeps the rate in force", async () => {
    await openRate("6109");
    fill("Starts on", "2027-04-01");
    await pick("Rate", "Lower rate up to a price");
    await pick("Rate above the limit", "40%");
    fill("Price limit per piece, before tax, in rupees", "3000");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: "Change rate for 1 code" }));
    await screen.findByRole("dialog");
    fill("Starts on", "2027-04-01");
    await pick("GST rate", "5%");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    expect(await history("6109")).toEqual([SEED_ENTRY, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } }]);
  });

  // ADR-131: a later change is inserted in order; the rate in force and the earlier future rate stay as they are
  it("a later change inserts in date order without touching earlier entries", async () => {
    await hsnRepo.update("hsn-6109", { rates: [SEED_ENTRY, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } }] } as never);
    await openRate("6109");
    fill("Starts on", "2027-10-01");
    await pick("GST rate", "18%");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6109 changes to 18% from 1 Oct 2027."));
    expect(await history("6109")).toEqual([
      SEED_ENTRY,
      { from: "2027-04-01", rule: { kind: "flat", rate: 5 } },
      { from: "2027-10-01", rule: { kind: "flat", rate: 18 } },
    ]);
    // Next change is still the first future entry.
    expect(within(await rowOf("6109")).getByText("5% from 1 Apr 2027")).toBeInTheDocument();
  });

  // §4.1: the action shows only while N >= 1 rows are ticked
  it("unticking every row hides the action", async () => {
    as("usr-farah");
    await tick("6109");
    expect(screen.getByRole("button", { name: "Change rate for 1 code" })).toBeInTheDocument();
    await tick("6110");
    expect(screen.getByRole("button", { name: "Change rate for 2 codes" })).toBeInTheDocument();
    await tick("6109", "6110");
    expect(screen.queryByRole("button", { name: /Change rate for/ })).toBeNull();
  });

  // Concurrency: a double click on Apply writes once
  it("a double click on Apply applies once", async () => {
    await openRate("6109");
    fill("Starts on", "2027-04-01");
    await pick("GST rate", "5%");
    const button = screen.getByRole("button", { name: "Apply" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast).toHaveBeenCalledTimes(1);
    expect(await history("6109")).toHaveLength(2);
  });
});

describe("Move styles edges (E2.5, R7, R10, ADR-132)", () => {
  const openMove = async (user = "usr-farah") => {
    as(user);
    fireEvent.click(await screen.findByRole("button", { name: "Move styles" }));
    await screen.findByRole("dialog");
  };
  const styleHsn = async (id: string) => (await styleRepo.list({ pageSize: 1000 })).items.find((s) => s.id === id)!.hsn;
  const deptHsn = async (id: string) => (await departmentRepo.list({ pageSize: 1000 })).items.find((d) => d.id === id)!.hsn;

  // R10: "1 style" with the department part left out
  it("one style and no department gives '1 style now uses HSN 6105.'", async () => {
    await openMove();
    await pick("From HSN code", /^6212 /);
    await pick("To HSN code", /^6105 /);
    expect(within(screen.getByRole("table", { name: "Move preview" })).getAllByRole("row")).toHaveLength(2);
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 style now uses HSN 6105."));
    expect(await styleHsn("sty-lunge-bra-top")).toBe("6105");
  });

  // R10: plural styles, department part left out
  it("two styles and no department gives '2 styles now use HSN 6105.'", async () => {
    await departmentRepo.update("dep-women-tops", { hsn: "6105" } as never);
    await openMove();
    await pick("From HSN code", /^6109 /);
    await pick("To HSN code", /^6105 /);
    await pick("Department", "Women tops");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 styles now use HSN 6105."));
    expect(await styleHsn("sty-aura-tee")).toBe("6105");
    expect(await styleHsn("sty-glide-crop-tee")).toBe("6105");
    expect(await styleHsn("sty-pace-tee")).toBe("6109");
  });

  // R10: "1 department" with the style part left out
  it("one department and no style gives '1 department now uses HSN 6105.'", async () => {
    await styleRepo.update("sty-base-layer", { hsn: "6110" } as never);
    await openMove();
    await pick("From HSN code", /^6109 /);
    await pick("To HSN code", /^6105 /);
    await pick("Department", "Men layers");
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 department now uses HSN 6105."));
    expect(await deptHsn("dep-men-layers")).toBe("6105");
    expect(await deptHsn("dep-men-tops")).toBe("6109");
  });

  // R7 worked example (no department) + material keeps its code + Used by updates
  it("with no department moves 7 styles and 4 departments; the material keeps 6109 and Used by updates", async () => {
    as("usr-farah");
    expect(within(await rowOf("6105")).getByText("Not used")).toBeInTheDocument();
    expect(within(await rowOf("6109")).getByText("7 styles · 4 departments · 1 material")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Move styles" }));
    await screen.findByRole("dialog");
    await pick("From HSN code", /^6109 /);
    await pick("To HSN code", /^6105 /);
    const preview = screen.getByRole("table", { name: "Move preview" });
    expect(within(preview).getAllByText("6109 → 6105")).toHaveLength(11);
    expect(within(preview).getAllByText("Style")).toHaveLength(7);
    expect(within(preview).getAllByText("Department")).toHaveLength(5); // 4 rows + the column header
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("7 styles and 4 departments now use HSN 6105."));
    const material = (await materialRepo.list({ pageSize: 1000 })).items.find((m) => m.code === "GAR-PACE-TEE")!;
    expect(material.hsn).toBe("6109");
    // BUG (tax-page.tsx:57): "Used by" is an accessorFn, and TanStack caches accessor values per row while `codes` is
    // unchanged; a move changes styles/departments only, so the column keeps "7 styles · 4 departments · 1 material".
    await waitFor(async () => expect(within(await rowOf("6109")).getByText("1 material")).toBeInTheDocument());
    expect(within(await rowOf("6105")).getByText("7 styles · 4 departments")).toBeInTheDocument();
  });

  // ADR-132: the move does not touch rates; a future rate on the target stays
  it("moving to a code with a future rate leaves that rate intact", async () => {
    const future = [SEED_ENTRY, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } }];
    await hsnRepo.update("hsn-6105", { rates: future } as never);
    await openMove();
    await pick("From HSN code", /^6212 /);
    await pick("To HSN code", /^6105 /);
    apply();
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(await history("6105")).toEqual(future);
    expect(await history("6212")).toHaveLength(1);
  });

  // R9: a buyer and a store user see no ticks, no Move and no Change rate
  it.each([
    ["a buyer", "usr-aditi"],
    ["a store user", "usr-priya"],
  ])("%s sees no ticks and no bulk actions", async (_, user) => {
    as(user);
    await screen.findByText("Only finance and the founder can change the tax master.");
    await within(table()).findByText("6109", { selector: "span.font-mono" });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Move styles" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Change rate for/ })).toBeNull();
  });

  // Concurrency: a double click on Apply moves and toasts once
  it("a double click on Apply applies once", async () => {
    await openMove();
    await pick("From HSN code", /^6109 /);
    await pick("To HSN code", /^6105 /);
    await pick("Department", "Men tops");
    const button = screen.getByRole("button", { name: "Apply" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast).toHaveBeenCalledWith("3 styles and 1 department now use HSN 6105.");
    expect(toast).toHaveBeenCalledTimes(1);
  });
});
