import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import HandheldHome from "./page";

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  render(<HandheldHome />, { wrapper: AppProviders });
  return screen.queryAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
};

const RECEIVE = ["Receive transfer", "/m/receive"];
const RECEIVE_GOODS = ["Receive goods", "/m/receive-goods"];
const PUTAWAY = ["Put away", "/m/putaway"];
const PICK = ["Pick", "/m/pick"];
const COUNT = ["Count", "/m/count"];
const APPROVALS = ["Approvals", "/m/approvals"];

describe("/m home", () => {
  beforeEach(() => localStorage.clear());

  it("founder sees all four tasks in order", () => {
    expect(as("usr-sujith")).toEqual([RECEIVE, RECEIVE_GOODS, PUTAWAY, PICK, COUNT, APPROVALS]);
  });

  it("warehouse sees all four tasks", () => {
    expect(as("usr-rajesh")).toEqual([RECEIVE, RECEIVE_GOODS, PUTAWAY, PICK, COUNT]);
  });

  it("a store manager has no bins: Receive and Count only", () => {
    expect(as("usr-priya")).toEqual([RECEIVE, COUNT]);
  });

  it("sourcing sees only Receive goods", () => {
    expect(as("usr-aditi")).toEqual([RECEIVE_GOODS]);
  });
});

describe("/m home: My tasks", () => {
  beforeEach(() => localStorage.clear());

  const open = async (id: string) => {
    localStorage.setItem(SESSION_KEY, id);
    render(<HandheldHome />, { wrapper: AppProviders });
    return screen.findByRole("region", { name: "My tasks" });
  };

  it("shows a loading state first, then the tasks as big links to the handheld screen where there is one", async () => {
    const section = await open("usr-rajesh");
    expect(section).toHaveTextContent("My tasks");
    await waitFor(() => expect(section.querySelector("[aria-busy]")).toBeNull());
    const hrefs = within(section).queryAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(h).toMatch(/^\/(m|warehouse|stock|selling)\//);
    const online = within(section).queryByRole("link", { name: /Online orders to pick/ });
    if (online) expect(online).toHaveAttribute("href", "/m/pick");
    const putaway = within(section).queryByRole("link", { name: /Pieces to put away/ });
    if (putaway) expect(putaway).toHaveAttribute("href", "/m/putaway");
  });

  it("says nothing waits when there is nothing for the user", async () => {
    const section = await open("usr-anil");
    expect(await within(section).findByText("Nothing waits for you.")).toBeInTheDocument();
  });

  it("a store user sees no warehouse tasks", async () => {
    const section = await open("usr-priya");
    await waitFor(() => expect(section.querySelector("[aria-busy]")).toBeNull());
    expect(within(section).queryByRole("link", { name: /Pieces to put away|Online orders|Pick TB/ })).toBeNull();
  });
});
