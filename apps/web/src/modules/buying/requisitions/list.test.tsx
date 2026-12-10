import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";

import { RequisitionList } from "./list";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const show = () => render(<RequisitionList />, { wrapper: AppProviders });

describe("RequisitionList", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
  });

  it("says in a sentence how many are waiting, and lists the seeded requisitions", async () => {
    show();
    expect(await screen.findByRole("heading", { level: 1, name: "2 requisitions are waiting for approval" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "REQ-000002" })).toHaveAttribute("href", "/buying/requisitions/view?id=req-002");
    expect(screen.getByRole("link", { name: "New requisition" })).toHaveAttribute("href", "/buying/requisitions/new");
  });

  it("filters by group", async () => {
    show();
    await screen.findByRole("link", { name: "REQ-000002" });
    fireEvent.click(screen.getByRole("radio", { name: "Drafts" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "REQ-000002" })).toBeNull());
    expect(screen.getByRole("link", { name: "REQ-000001" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Closed" }));
    const table = await screen.findByRole("table");
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(4)); // header + rejected, withdrawn, converted
  });

  it("opens a requisition when its row is clicked", async () => {
    show();
    fireEvent.click((await screen.findByRole("link", { name: "REQ-000003" })).closest("tr")!);
    expect(push).toHaveBeenCalledWith("/buying/requisitions/view?id=req-003");
  });
});
