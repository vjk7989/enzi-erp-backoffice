import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { defectTypeRepo } from "./data";
import { DefectTypeList } from "./list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => localStorage.clear());

describe("defect types", () => {
  it("refuses a repeated name and switches a type off and on", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    fireEvent.click(await screen.findByRole("button", { name: "Switch off Uneven hem" }));
    fireEvent.click(await screen.findByRole("button", { name: "Switch on Uneven hem" }));
    await screen.findByRole("button", { name: "Switch off Uneven hem" });

    fireEvent.click(screen.getByRole("button", { name: "Edit Uneven hem" }));
    const d = within(await screen.findByRole("dialog"));
    fireEvent.change(d.getByLabelText("Name"), { target: { value: " loose THREAD " } });
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    expect(await d.findByRole("alert")).toHaveTextContent("There is already a defect type called Loose thread.");

    fireEvent.change(d.getByLabelText("Name"), { target: { value: "Crooked hem" } });
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await defectTypeRepo.get("def-uneven-hem"))?.name).toBe("Crooked hem"));
    expect((await defectTypeRepo.list({ pageSize: 100 })).items).toHaveLength(14);
  });

  it("shows other roles the list without buttons", async () => {
    renderAs(<DefectTypeList />, "usr-farah");
    expect(await screen.findByText("Needle fragment")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Add|Edit|Switch)/ })).toBeNull();
  });
});
