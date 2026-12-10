import { render, screen } from "@testing-library/react";

import { RecordRoute } from "./record-route";

let query = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(query) }));

const show = () =>
  render(<RecordRoute backHref="/buying/purchase-orders" backLabel="Purchase orders" render={(id) => <p>Record {id}</p>} />);

describe("RecordRoute", () => {
  it("renders the record named in ?id=", () => {
    query = "id=po-in-000212";
    show();
    expect(screen.getByText("Record po-in-000212")).toBeInTheDocument();
  });

  it("passes the id decoded", () => {
    query = `id=${encodeURIComponent("ST 22/91")}`;
    show();
    expect(screen.getByText("Record ST 22/91")).toBeInTheDocument();
  });

  it.each(["", "id=", "other=1"])("says no record was chosen for %j, with a way back", (q) => {
    query = q;
    show();
    expect(screen.getByText("No record was chosen.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to purchase orders" })).toHaveAttribute("href", "/buying/purchase-orders");
    expect(screen.queryByText(/^Record /)).toBeNull();
  });
});
