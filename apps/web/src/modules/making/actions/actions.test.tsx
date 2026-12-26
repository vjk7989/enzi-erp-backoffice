import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers } from "@/src/data/users";
import { makingItems } from "@/src/modules/attention/making-items";

import { actionRepo } from "./data";
import { ActionDetail } from "./detail";
import { ActionForm } from "./form";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/making/actions", useSearchParams: () => new URLSearchParams() }));

const as = (role: string) => localStorage.setItem(SESSION_KEY, readUsers().find((u) => u.role === role)!.id);
const all = async () => (await actionRepo.list({ pageSize: 100 })).items;
const items = async (today: string) =>
  makingItems({ users: readUsers(), actions: await all(), supplierName: () => "Kavya" } as never, today).filter((i) => i.recordId === "ca-000001");

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  router.push.mockClear();
});

describe("corrective action screens", () => {
  it("fills the form from the address values and a double click makes one action", async () => {
    as("qc");
    render(<ActionForm supplier="sup-kavya" problem="Holes in the fabric" source={{ type: "roll", id: "R-1" }} />, { wrapper: AppProviders });
    expect(screen.getByLabelText("What is wrong")).toHaveValue("Holes in the fabric");
    fireEvent.click(screen.getByRole("combobox", { name: "Owner" }));
    fireEvent.click(await screen.findByRole("option", { name: "Meera Iyer" }));
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2099-01-01" } });
    const open = screen.getByRole("button", { name: "Open action" });
    fireEvent.click(open);
    fireEvent.click(open);
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    fireEvent.click(open);
    await waitFor(async () => expect(await all()).toHaveLength(4));
    expect((await all()).at(-1)).toMatchObject({ number: "CA-000004", supplierId: "sup-kavya", source: { type: "roll", id: "R-1" } });
  });

  it("says why a save failed, and changes the owner of an open action", async () => {
    as("qc");
    render(<ActionDetail id="ca-000001" />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Change owner or date" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Owner" }));
    expect(screen.queryByRole("option", { name: "Rajesh Patil" })).toBeNull();
    fireEvent.click(await screen.findByRole("option", { name: "Meera Iyer" }));

    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("The storage is full.");
    });
    fireEvent.click(screen.getByRole("button", { name: "Save change" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The storage is full.");
    full.mockRestore();

    fireEvent.click(screen.getByRole("button", { name: "Save change" }));
    expect(await screen.findByText("Meera Iyer changed the owner from Aditi Rao to Meera Iyer.", { exact: false })).toBeInTheDocument();
    expect((await actionRepo.get("ca-000001"))!.ownerId).toBe("usr-meera");
  });

  it.each([
    ["owner", { dueOn: "2027-09-01" }, "Meera Iyer changed the owner from Aditi Rao to Meera Iyer."],
    ["date", { ownerId: "usr-sujith" }, "Meera Iyer changed the due date from 2027-06-30 to 2027-08-15."],
  ])("changing only the %s keeps what was changed elsewhere after the form opened", async (only, elsewhere, line) => {
    as("qc");
    render(<ActionDetail id="ca-000001" />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Change owner or date" }));
    await actionRepo.update("ca-000001", elsewhere);
    if (only === "owner") {
      fireEvent.click(screen.getByRole("combobox", { name: "Owner" }));
      fireEvent.click(await screen.findByRole("option", { name: "Meera Iyer" }));
    } else fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2027-08-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Save change" }));
    await waitFor(async () => expect((await actionRepo.get("ca-000001"))!.history.at(-1)!.text).toBe(line));
    expect(await actionRepo.get("ca-000001")).toMatchObject({ ...elsewhere, ...(only === "owner" ? { ownerId: "usr-meera" } : { dueOn: "2027-08-15" }) });
  });

  it("is late from the day after it is due, and the item goes when it is marked done", async () => {
    expect(await items("2027-06-30")).toEqual([]);
    expect((await items("2027-07-01")).map((i) => [i.kind, i.ownerId])).toEqual([["action-late", "usr-aditi"], ["action-late", "usr-meera"]]);

    as("sourcing");
    render(<ActionDetail id="ca-000001" />, { wrapper: AppProviders });
    fireEvent.change(await screen.findByLabelText("What was fixed"), { target: { value: "Needle log added" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    expect(await screen.findByText("Waiting for quality control to check it.")).toBeInTheDocument();
    expect((await items("2027-07-01")).map((i) => [i.kind, i.ownerId])).toEqual([["action-check", "usr-meera"]]);
  });
});
