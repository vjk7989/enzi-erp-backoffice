// E32.5 edges: the form from an inspection link, failed save and retry, repeated clicks, stale screens, list filter, pages by role (AC 1, 2, 5).
import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

import ListPage from "@/app/(console)/making/actions/page";
import NewPage from "@/app/(console)/making/actions/new/page";
import ViewPage from "@/app/(console)/making/actions/view/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { newActionHref } from "@/src/shell/links";

import { inspectionRepo } from "../inspections/data";
import { InspectionDetail } from "../inspections/detail";
import { actionRepo } from "./data";

const push = vi.hoisted(() => vi.fn());
const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/making/actions",
  useSearchParams: () => new URLSearchParams(params.q),
  notFound: vi.fn(),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  params.q = "";
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 20, 12));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const show = (userId: string, ui: ReactElement, q = "") => {
  localStorage.setItem(SESSION_KEY, userId);
  params.q = q;
  return render(ui, { wrapper: AppProviders });
};
const rows = async () => (await actionRepo.list({ pageSize: 1000 })).items;
const one = async (id: string) => (await actionRepo.get(id))!;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const pickOwner = async (name: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: "Owner" }));
  fireEvent.click(await screen.findByRole("option", { name }));
};
const queryOf = (href: string) => href.slice(href.indexOf("?") + 1);

describe("the new action form", () => {
  it("a failed inspection's link fills it in, with & # + % and quotes unharmed, and the action keeps its source", async () => {
    const text = 'Seam & hem #2: 50% + "loose" = bad?';
    const insp = (await inspectionRepo.get("ins-000004"))!;
    await inspectionRepo.update(insp.id, { defects: [{ ...insp.defects[0], description: text }] });
    const page = show("usr-meera", <InspectionDetail id="ins-000004" />);
    const link = await screen.findByRole("link", { name: "Open corrective action" });
    await waitFor(() => expect(link.getAttribute("href")).toContain("supplier=sup-kavya"));
    const href = link.getAttribute("href")!;
    page.unmount();

    show("usr-meera", <NewPage />, queryOf(href));
    expect(screen.getByLabelText("What is wrong")).toHaveValue(`INS-000004 failed. ${text}`);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Kavya Apparels Tiruppur"));
    expect(screen.getByText("From: inspection")).toBeInTheDocument();
    await pickOwner("Aditi Rao");
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-12-20" } });
    click("Open action");
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await rows()).at(-1)).toMatchObject({ problem: `INS-000004 failed. ${text}`, supplierId: "sup-kavya", source: { type: "inspection", id: "ins-000004" } });
  });

  it("a source type that does not exist is left out, not saved", () => {
    show("usr-meera", <NewPage />, "type=order&source=x&problem=Holes");
    expect(screen.getByLabelText("What is wrong")).toHaveValue("Holes");
    expect(screen.queryByText(/^From:/)).toBeNull();
  });

  it("a failed save says why and writes nothing; the retry makes one action however often it is clicked", async () => {
    show("usr-aditi", <NewPage />, queryOf(newActionHref({ supplier: "sup-kavya", problem: "Holes", type: "roll", source: "R-1" })));
    await pickOwner("Meera Iyer");
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-12-19" } });
    click("Open action");
    expect(await screen.findByRole("alert")).toHaveTextContent("The due date must be today or later.");

    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-12-20" } });
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("The storage is full.");
    });
    click("Open action");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The storage is full."));
    full.mockRestore();
    expect(await rows()).toHaveLength(3);
    expect(push).not.toHaveBeenCalled();

    click("Open action");
    click("Open action");
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    click("Open action");
    await new Promise((r) => setTimeout(r, 50));
    expect((await rows()).map((a) => a.number)).toEqual(["CA-000001", "CA-000002", "CA-000003", "CA-000004"]);
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("the action page", () => {
  it("a double click on Mark done writes one history line; a blank fix writes none", async () => {
    show("usr-aditi", <ViewPage />, "id=ca-000001");
    fireEvent.change(await screen.findByLabelText("What was fixed"), { target: { value: "   " } });
    click("Mark done");
    expect(await screen.findByRole("alert")).toHaveTextContent("Say what was fixed.");
    expect((await one("ca-000001")).history).toHaveLength(1);

    fireEvent.change(screen.getByLabelText("What was fixed"), { target: { value: "Needle log" } });
    const button = screen.getByRole("button", { name: "Mark done" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText("Waiting for quality control to check it.")).toBeInTheDocument();
    expect(await one("ca-000001")).toMatchObject({ status: "done", fix: "Needle log" });
    expect((await one("ca-000001")).history).toHaveLength(2);
  });

  it("not fixed needs a date, then reopens with it and keeps the earlier lines", async () => {
    const before = await one("ca-000001");
    const done = { at: "2026-12-19T09:00:00.000Z", by: "Aditi Rao", text: "Aditi Rao marked it done: Needle log" };
    await actionRepo.update(before.id, { status: "done", fix: "Needle log", history: [...before.history, done] });
    show("usr-meera", <ViewPage />, "id=ca-000001");
    fireEvent.click(await screen.findByRole("button", { name: "Not fixed: reopen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pick a due date.");
    expect((await one(before.id)).status).toBe("done");

    fireEvent.change(screen.getByLabelText("New due date"), { target: { value: "2026-12-28" } });
    click("Not fixed: reopen");
    expect(await screen.findByRole("button", { name: "Mark done" })).toBeInTheDocument();
    const after = await one(before.id);
    expect(after).toMatchObject({ status: "open", dueOn: "2026-12-28" });
    expect(after.history.slice(0, 2)).toEqual([...before.history, done]);
    expect(after.history).toHaveLength(3);
  });

  it("a stale screen is judged on the stored action: closed elsewhere, it cannot be marked done", async () => {
    show("usr-meera", <ViewPage />, "id=ca-000001");
    fireEvent.change(await screen.findByLabelText("What was fixed"), { target: { value: "Mine" } });
    await actionRepo.update("ca-000001", { status: "closed", fix: "Theirs" });
    const stored = await one("ca-000001");
    click("Mark done");
    expect(await screen.findByRole("alert")).toHaveTextContent("Only an open action can be marked done.");
    expect(await one("ca-000001")).toEqual(stored);
  });
});

describe("the list and the pages by role", () => {
  it("each chip shows only its status, and Any status brings all back, soonest due first", async () => {
    await actionRepo.update("ca-000002", { status: "done", fix: "x" });
    show("usr-meera", <ListPage />);
    await screen.findByRole("link", { name: "CA-000001" });
    const numbers = () => screen.getAllByRole("link", { name: /^CA-/ }).map((l) => l.textContent);
    const chip = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
    for (const [name, want] of [["Open", ["CA-000001"]], ["Done, to check", ["CA-000002"]], ["Closed", ["CA-000003"]], ["Any status", ["CA-000003", "CA-000001", "CA-000002"]]] as const) {
      chip(name);
      expect(numbers(), name).toEqual(want);
    }
  });

  it.each([
    ["usr-sujith", true, true],
    ["usr-meera", true, true],
    ["usr-aditi", true, false],
    ["usr-kabir", false, false],
    ["usr-anil", false, false],
  ])("%s: may open and mark done %s, may check %s", async (id, manage, check) => {
    await actionRepo.update("ca-000002", { status: "done", fix: "x" });
    const list = show(id, <ListPage />);
    await screen.findByRole("link", { name: "CA-000001" });
    expect(screen.queryByRole("link", { name: "New action" }) !== null).toBe(manage);
    list.unmount();

    const form = show(id, <NewPage />);
    expect(screen.queryByRole("button", { name: "Open action" }) !== null).toBe(manage);
    form.unmount();

    const open = show(id, <ViewPage />, "id=ca-000001");
    await screen.findByText("What is wrong");
    expect(screen.queryByRole("button", { name: "Mark done" }) !== null).toBe(manage);
    expect(screen.queryByRole("button", { name: "Change owner or date" }) !== null).toBe(manage);
    open.unmount();

    show(id, <ViewPage />, "id=ca-000002");
    await screen.findByText("What is wrong");
    expect(screen.queryByRole("button", { name: "Fixed: close it" }) !== null).toBe(check);
    expect(screen.queryByRole("button", { name: "Not fixed: reopen" }) !== null).toBe(check);
  });
});
