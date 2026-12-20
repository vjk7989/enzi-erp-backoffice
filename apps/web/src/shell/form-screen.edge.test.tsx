// E30.4 edges: FormScreen (no back link, pending clicks, async rejection, noValidate) and its adoption in PromotionForm
// (clash error still shown, a fixed field clears its error on resubmit).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { PromotionForm } from "@/src/modules/selling/promotions/promotion-form";

import { FormScreen } from "./form-screen";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/selling/promotions", useSearchParams: () => new URLSearchParams() }));

const props = { eyebrow: "Buying", title: "New thing", submitLabel: "Save thing", cancelHref: "/buying/things" };
const saveBtn = () => screen.getByRole("button", { name: "Save thing" });

describe("FormScreen edges", () => {
  it("without a back prop shows no back link, only Cancel; with one it links to back.href", () => {
    const { unmount } = render(<FormScreen {...props} onSubmit={() => {}}>x</FormScreen>);
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["Cancel"]);
    unmount();
    render(<FormScreen {...props} back={{ label: "Buying · Things", href: "/buying/things" }} subtitle="Sub" onSubmit={() => {}}>x</FormScreen>);
    expect(screen.getByRole("link", { name: "Buying · Things" })).toHaveAttribute("href", "/buying/things");
    expect(screen.getByText("Sub")).toBeInTheDocument();
  });

  it("the form is noValidate, Save is type=submit, Cancel is not a button that submits", () => {
    const onSubmit = vi.fn();
    render(<FormScreen {...props} onSubmit={onSubmit}><input aria-label="Qty" required /></FormScreen>);
    const form = saveBtn().closest("form")!;
    expect(form).toHaveAttribute("novalidate");
    expect(saveBtn()).toHaveAttribute("type", "submit");
    fireEvent.click(screen.getByRole("link", { name: "Cancel" }));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(saveBtn());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("clicking Save twice while pending never calls onSubmit", () => {
    const onSubmit = vi.fn();
    render(<FormScreen {...props} pending onSubmit={onSubmit}>x</FormScreen>);
    fireEvent.click(saveBtn());
    fireEvent.click(saveBtn());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("pending false and undefined both leave Save enabled; toggling pending re-enables it", () => {
    const { rerender } = render(<FormScreen {...props} pending={false} onSubmit={() => {}}>x</FormScreen>);
    expect(saveBtn()).toBeEnabled();
    rerender(<FormScreen {...props} pending onSubmit={() => {}}>x</FormScreen>);
    expect(saveBtn()).toBeDisabled();
    rerender(<FormScreen {...props} onSubmit={() => {}}>x</FormScreen>);
    expect(saveBtn()).toBeEnabled();
  });

  it("an async onSubmit that rejects does not crash the render", async () => {
    let p: Promise<void> | undefined;
    const onSubmit = vi.fn(() => {
      p = Promise.reject(new Error("boom"));
      // FormScreen drops the promise (`void onSubmit()`); keep the test free of an unhandled rejection.
      p.catch(() => {});
      return p;
    });
    render(<FormScreen {...props} onSubmit={onSubmit}><input aria-label="Name" /></FormScreen>);
    fireEvent.click(saveBtn());
    await act(async () => {
      await p!.catch(() => {});
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "New thing" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
  });
});

describe("PromotionForm on FormScreen + useZodForm", () => {
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save promotion" }));
  const open = async () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<PromotionForm />, { wrapper: AppProviders });
    await screen.findByLabelText("Name");
  };

  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
  });

  it("keeps the header, the back link and the Cancel link to the list", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "Add a promotion" })).toBeInTheDocument();
    expect(screen.getByText("Applies at the till and on web orders while it is live.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Selling · Promotions" })).toHaveAttribute("href", "/selling/promotions");
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/selling/promotions");
  });

  it("a fixed name clears its error on resubmit while the still-missing code keeps its own", async () => {
    await open();
    type("Percent off", "10");
    type("Ends on", "2099-01-01");
    save();
    expect(await screen.findByText("Enter a name.")).toBeInTheDocument();
    expect(screen.getByText("A code offer needs a code")).toBeInTheDocument();
    type("Name", "Fixed");
    save();
    await waitFor(() => expect(screen.queryByText("Enter a name.")).not.toBeInTheDocument());
    expect(screen.getByText("A code offer needs a code")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("shows the code-clash error, then saves once the code is changed and the clash error is gone", async () => {
    await open();
    type("Name", "Clash");
    type("Percent off", "5");
    type("Code", "ENZI10");
    type("Starts on", "2026-12-05");
    type("Ends on", "2026-12-20");
    save();
    expect(await screen.findByText("Code ENZI10 is already used by ENZI10 welcome code on those dates.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save promotion" })).toBeEnabled();
    type("Code", "FRESH5");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/selling/promotions"));
    expect(screen.queryByText(/is already used by/)).not.toBeInTheDocument();
  });
});
