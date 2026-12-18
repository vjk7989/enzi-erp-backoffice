import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { toast } from "@enzi/ui";

import { CompanyPage } from "./company-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<CompanyPage />, { wrapper: AppProviders });
};
const openIndia = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Edit ENZI India" }));
  return screen.findByRole("dialog");
};

describe("Company page", () => {
  it("shows both companies and the GSTINs link", async () => {
    as("usr-farah");
    expect(await screen.findByText("ENZI India")).toBeInTheDocument();
    expect(screen.getByText("ENZI Singapore")).toBeInTheDocument();
    expect(screen.getByText("AAEZD1234A")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "GSTINs" })).toHaveAttribute("href", "/settings/gstins");
    expect(screen.getByText("ENZI Singapore holds a UEN, not a GSTIN.")).toBeInTheDocument();
  });

  it("saves the edited fields and toasts", async () => {
    as("usr-sujith");
    await openIndia();
    fireEvent.change(screen.getByLabelText("Legal name"), { target: { value: "ENZI Apparel Limited" } });
    fireEvent.change(screen.getByLabelText("Registered address"), { target: { value: "Pune" } });
    fireEvent.change(screen.getByLabelText("PAN"), { target: { value: "aaezd9999z" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ENZI India is saved."));
    expect(await screen.findByText("ENZI Apparel Limited")).toBeInTheDocument();
    expect(screen.getByText("AAEZD9999Z")).toBeInTheDocument();
  });

  it("refuses a bad PAN and a blank name, and saves nothing", async () => {
    as("usr-farah");
    await openIndia();
    fireEvent.change(screen.getByLabelText("PAN"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a 10-character PAN, like AAEZD1234A.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter the company name.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  it("refuses a bad UEN for Singapore", async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Edit ENZI Singapore" }));
    fireEvent.change(screen.getByLabelText("UEN"), { target: { value: "bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a UEN, like 201912345K.")).toBeInTheDocument();
  });

  it("has no country or currency fields, and Cancel closes without a prompt", async () => {
    as("usr-farah");
    await openIndia();
    expect(screen.queryByLabelText("Country")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Currency")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("is read-only without money.post", async () => {
    as("usr-priya");
    await screen.findByText("ENZI India");
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.getByText("Only finance and the founder can change company details and GSTINs.")).toBeInTheDocument();
  });
});
