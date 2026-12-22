import { render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { postJournals } from "../data";
import { GeneralLedger } from "./general-ledger";
import { TrialBalance } from "./trial-balance";

const search = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search.q), useRouter: () => ({ push: vi.fn() }) }));

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const post = () =>
  postJournals(
    [
      {
        companyId: "co-sg",
        date: "2026-12-10",
        source: "manual",
        memo: "Opening cash",
        lines: [
          { account: "1100", debit: 5000, credit: 0 },
          { account: "3000", debit: 0, credit: 5000 },
        ],
        by: "usr-farah",
        at: "2026-12-14T10:00:00.000Z",
      },
    ],
    finance,
  );
const show = (ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, "usr-farah");
  return render(ui, { wrapper: AppProviders });
};

beforeEach(() => {
  localStorage.clear();
  search.q = "";
});

describe("general ledger", () => {
  it("asks for an account first", async () => {
    show(<GeneralLedger />);
    expect(await screen.findByText("Choose an account to see its ledger.")).toBeInTheDocument();
  });

  it("shows opening, the entry linked to its journal, and closing for the scope in the address", async () => {
    await post();
    search.q = "company=co-sg&account=1100&from=2026-04-01&to=2027-03-31";
    show(<GeneralLedger />);
    expect(await screen.findByRole("link", { name: "JE-SG-2627-000001" })).toHaveAttribute("href", "/money/journals/view?id=JE-SG-2627-000001");
    expect(screen.getByRole("row", { name: /Opening balance/ })).toHaveTextContent("0.00");
    expect(screen.getByRole("row", { name: /Closing balance/ })).toHaveTextContent("50.00");
  });

  it("is reached from the trial balance account code with the same scope", async () => {
    await post();
    show(<TrialBalance />);
    const href = (await screen.findByRole("link", { name: /^1100 / })).getAttribute("href")!;
    const [path, query] = href.split("?");
    expect(path).toBe("/money/journals/general-ledger");
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({ company: "co-sg", account: "1100", from: "2026-04-01", to: "2027-03-31" });
  });
});
