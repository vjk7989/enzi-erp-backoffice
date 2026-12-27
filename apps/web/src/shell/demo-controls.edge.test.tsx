import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import SettingsPage from "@/app/(console)/settings/page";
import SignInPage from "@/app/sign-in/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY, useSession } from "@/src/data/session";
import { requisitionRepo } from "@/src/modules/buying/requisitions/data";
import { RequisitionList } from "@/src/modules/buying/requisitions/list";

import { Sidebar } from "./sidebar";

const toast = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/settings"), useRouter: () => ({ push: vi.fn(), replace }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

function Can() {
  const { user, can } = useSession();
  return <p data-testid="can">{`${user.id}:${can("sample.approve") ? "approve" : "no"}:${can("po.raise") ? "raise" : "no"}`}</p>;
}

function SetUser({ id }: { id: string }) {
  const { setUser } = useSession();
  return <button onClick={() => setUser(id)}>{`set ${id}`}</button>;
}

const App = () => (
  <>
    <Sidebar />
    <SettingsPage />
    <Can />
  </>
);

const openMenu = async () => {
  fireEvent.keyDown(screen.getByRole("button", { name: /Switch the demo user/ }), { key: "Enter" });
  return screen.findAllByRole("menuitem");
};

/** Sign in as another demo account the way a person does: the one-click button on the sign-in page. */
const signInAs = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  replace.mockClear();
  vi.mocked(usePathname).mockReturnValue("/settings");
});

describe("demo user switcher (S1.3.3)", () => {
  it("signing in as another demo account updates the greeting, the role line and can() at once", async () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(
      <>
        <AppProviders>
          <App />
        </AppProviders>
        <SignInPage />
      </>,
    );
    expect(screen.getByText(/You are using the console as Sujith\./)).toBeInTheDocument();
    expect(screen.getByTestId("can")).toHaveTextContent("usr-sujith:approve:raise");

    signInAs(/^Sign in as Meera Iyer,/);
    await waitFor(() => expect(screen.getByText(/You are using the console as Meera Iyer\./)).toBeInTheDocument());
    expect(screen.getByText("Quality")).toBeInTheDocument();
    expect(screen.getByText("MI")).toBeInTheDocument();
    expect(screen.getByTestId("can")).toHaveTextContent("usr-meera:no:no");
    expect(replace).toHaveBeenLastCalledWith("/today");

    signInAs(/^Sign in as Kabir Menon,/);
    await waitFor(() => expect(screen.getByTestId("can")).toHaveTextContent("usr-kabir:approve:no"));
    expect(screen.getByText("Design")).toBeInTheDocument();
  });

  it("the signed-in user survives a remount (a reload)", async () => {
    const first = render(<SignInPage />);
    signInAs(/^Sign in as Aditi Rao,/);
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBe("usr-aditi"));
    first.unmount();

    render(<App />, { wrapper: AppProviders });
    expect(screen.getByTestId("can")).toHaveTextContent("usr-aditi:no:raise");
    expect(screen.getByText(/You are using the console as Aditi Rao\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Signed in as Aditi Rao/ })).toBeInTheDocument();
  });

  it("the menu offers Switch demo account and Sign out; the sign-in page lists every demo account", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    const first = render(<App />, { wrapper: AppProviders });
    expect(screen.getByRole("button", { name: /Signed in as Farah Khan/ })).toBeInTheDocument();
    const items = await openMenu();
    expect(items.map((i) => i.textContent)).toEqual(["Switch demo account", "Sign out"]);
    expect(screen.getByRole("menuitem", { name: "Switch demo account" })).toHaveAttribute("href", "/sign-in");

    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
    expect(toast).toHaveBeenCalledWith("You are signed out.");
    first.unmount();

    render(<SignInPage />);
    const accounts = screen.getAllByRole("button", { name: /^Sign in as / });
    expect(accounts).toHaveLength(10);
    for (const name of ["Sujith", "Aditi Rao", "Kabir Menon", "Meera Iyer", "Farah Khan", "Rajesh Patil", "Priya Nair", "Neha Kulkarni", "Devika Shah", "Anil Mehta"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^Sign in as ${name},`) })).toBeInTheDocument();
    }
  });

  it("an unknown saved user falls back to the default user", () => {
    localStorage.setItem(SESSION_KEY, "usr-ghost");
    render(<App />, { wrapper: AppProviders });
    expect(screen.getByTestId("can")).toHaveTextContent("usr-sujith");
  });

  it("an unknown id passed to setUser is ignored", () => {
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    render(
      <>
        <Can />
        <SetUser id="usr-ghost" />
      </>,
      { wrapper: AppProviders },
    );
    fireEvent.click(screen.getByRole("button", { name: "set usr-ghost" }));
    expect(screen.getByTestId("can")).toHaveTextContent("usr-aditi");
    expect(localStorage.getItem(SESSION_KEY)).toBe("usr-aditi");
  });

  it("two mounted consoles stay in step when one switches", async () => {
    render(
      <>
        <AppProviders>
          <Can />
          <SetUser id="usr-kabir" />
        </AppProviders>
        <AppProviders>
          <p data-testid="other">
            <OtherName />
          </p>
        </AppProviders>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "set usr-kabir" }));
    await waitFor(() => expect(screen.getByTestId("other")).toHaveTextContent("Kabir Menon"));
  });
});

function OtherName() {
  return <>{useSession().user.name}</>;
}

describe("reset demo data (S1.3.3)", () => {
  it("the confirm is a question with a Keep it way out; keeping it changes neither data nor user", async () => {
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    await requisitionRepo.update("req-002", { status: "approved" });
    render(<App />, { wrapper: AppProviders });

    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Reset the demo data?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((await requisitionRepo.get("req-002"))?.status).toBe("approved");
    expect(screen.getByTestId("can")).toHaveTextContent("usr-aditi");
    expect(toast).not.toHaveBeenCalled();
  });

  it("Escape closes the confirm without resetting", async () => {
    await requisitionRepo.update("req-002", { status: "approved" });
    render(<App />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    fireEvent.keyDown(await screen.findByRole("alertdialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((await requisitionRepo.get("req-002"))?.status).toBe("approved");
  });

  it("confirm restores the seed records and the default user, with a toast", async () => {
    localStorage.setItem(SESSION_KEY, "usr-meera");
    await requisitionRepo.update("req-002", { status: "approved" });
    await requisitionRepo.remove("req-001");
    render(<App />, { wrapper: AppProviders });

    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reset the demo data" }));

    await waitFor(() => expect(screen.getByTestId("can")).toHaveTextContent("usr-sujith"));
    expect(screen.getByText(/You are using the console as Sujith\./)).toBeInTheDocument();
    expect((await requisitionRepo.get("req-002"))?.status).toBe("submitted");
    expect(await requisitionRepo.get("req-001")).toMatchObject({ number: "REQ-000001", status: "draft" });
    expect((await requisitionRepo.list()).total).toBe(7);
    expect(toast).toHaveBeenCalledWith("The demo data is back to its starting point.");
  });

  it("a list already on screen shows the seed again after the reset", async () => {
    await requisitionRepo.update("req-002", { status: "approved" });
    await requisitionRepo.update("req-007", { status: "approved" });
    render(
      <>
        <SettingsPage />
        <RequisitionList />
      </>,
      { wrapper: AppProviders },
    );
    expect(await screen.findByRole("heading", { level: 1, name: "No requisition is waiting for approval" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    await act(async () => {
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reset the demo data" }));
    });
    expect(await screen.findByRole("heading", { level: 1, name: "2 requisitions are waiting for approval" })).toBeInTheDocument();
  });

  it("resetting twice in a row is harmless", async () => {
    render(<App />, { wrapper: AppProviders });
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reset the demo data" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    }
    expect(toast).toHaveBeenCalledTimes(2);
    expect((await requisitionRepo.list()).total).toBe(7);
  });
});
